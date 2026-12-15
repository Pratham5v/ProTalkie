import os
import re
import logging
import tempfile
import threading
import uuid
from datetime import timedelta
from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Count, IntegerField, OuterRef, Q, Subquery
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import serializers, status
from rest_framework.authtoken.models import Token
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from twilio.base.exceptions import TwilioRestException
from twilio.rest import Client

from .models import AndroidDevice, Conversation, Friendship, Message, MessageReaction, MessageReceipt, Profile
from .fcm import send_chat_message, send_friend_request, send_test_notification, send_talkie
from .s3 import get_s3_client
from .stt import enqueue_talkie_transcription

logger = logging.getLogger(__name__)

class PhoneInput(serializers.Serializer):
    phone = serializers.RegexField(regex=r"^\+[1-9]\d{7,14}$", max_length=16)

class OTPInput(PhoneInput):
    code = serializers.RegexField(regex=r"^\d{4,10}$")

class TextInput(serializers.Serializer):
    text = serializers.CharField(max_length=10000, trim_whitespace=True)
    reply_to_id = serializers.UUIDField(required=False, allow_null=True)

class ProfileInput(serializers.Serializer):
    name = serializers.CharField(max_length=80, trim_whitespace=True)

def verify_service():
    if not all((settings.TWILIO_ACCOUNT_SID, settings.TWILIO_AUTH_TOKEN, settings.TWILIO_VERIFY_SERVICE_SID)):
        raise RuntimeError("Twilio Verify is not configured")
    return Client(settings.TWILIO_ACCOUNT_SID, settings.TWILIO_AUTH_TOKEN).verify.v2.services(settings.TWILIO_VERIFY_SERVICE_SID)

@api_view(["POST"])
@permission_classes([AllowAny])
def send_otp(request):
    data = PhoneInput(data=request.data)
    data.is_valid(raise_exception=True)
    try:
        result = verify_service().verifications.create(to=data.validated_data["phone"], channel="sms")
    except TwilioRestException:
        return Response({"detail":"Unable to send verification code."}, status=400)
    except RuntimeError:
        return Response({"detail":"Verification service is not configured."}, status=503)
    return Response({"status": result.status})

@api_view(["POST"])
@permission_classes([AllowAny])
def check_otp(request):
    data = OTPInput(data=request.data)
    data.is_valid(raise_exception=True)
    phone, code = data.validated_data["phone"], data.validated_data["code"]
    try:
        result = verify_service().verification_checks.create(to=phone, code=code)
    except TwilioRestException:
        return Response({"detail":"Unable to verify the code."}, status=400)
    except RuntimeError:
        return Response({"detail":"Verification service is not configured."}, status=503)
    if result.status != "approved":
        return Response({"detail":"Invalid verification code."}, status=400)
    with transaction.atomic():
        user, _ = get_user_model().objects.get_or_create(username=phone)
        profile, _ = Profile.objects.get_or_create(user=user, defaults={"phone":phone})
        token, _ = Token.objects.get_or_create(user=user)
    return Response({"token": token.key, "user": profile_data(profile)})

def profile_for(request):
    return get_object_or_404(Profile, user=request.user)

def member_conversation(request, conversation_id):
    profile = profile_for(request)
    conversation = get_object_or_404(Conversation.objects.filter(Q(user_a=profile)|Q(user_b=profile)), pk=conversation_id)
    if not Friendship.objects.filter(user_a=conversation.user_a, user_b=conversation.user_b, status="accepted").exists():
        from rest_framework.exceptions import PermissionDenied
        raise PermissionDenied("Chat is available after the friend request is accepted.")
    return conversation

def profile_data(profile):
    return {"id":str(profile.id), "phone":profile.phone, "name":profile.name}

@api_view(["GET", "PATCH", "POST"])
def profile(request):
    me = profile_for(request)
    if request.method == "GET":
        return Response(profile_data(me))
    data = ProfileInput(data=request.data)
    data.is_valid(raise_exception=True)
    me.name = data.validated_data["name"]
    me.save(update_fields=["name"])
    return Response(profile_data(me))



def _emit_user_event(profile_id, payload):
    if not profile_id:
        return
    try:
        layer = get_channel_layer()
        if layer is None:
            return
        async_to_sync(layer.group_send)(
            f"user_{profile_id}",
            {"type": "user.event", "payload": payload},
        )
    except Exception:
        logger.warning("Unable to emit websocket event", exc_info=False)

def _push_chat_message(recipient, sender, conversation, message):
    tokens = list(AndroidDevice.objects.filter(user=recipient).values_list("token", flat=True))
    if not tokens:
        return
    sender_label = (getattr(sender, "name", "") or "").strip() or sender.phone
    caption = (message.text_body or "").strip()
    if message.type == "text":
        preview = caption[:120] or "New message"
    elif message.type == "image":
        preview = f"Photo: {caption[:100]}" if caption else "Sent a photo"
    elif message.type == "video":
        preview = f"Video: {caption[:100]}" if caption else "Sent a video"
    elif message.type == "document":
        preview = f"File: {caption[:100]}" if caption else "Sent a file"
    elif message.type == "ping":
        preview = "Pinged you · Tap to reply or send a Talkie"
    else:
        preview = "New message"

    def _send():
        for token in tokens:
            try:
                send_chat_message(
                    token,
                    sender_label,
                    preview,
                    conversation_id=conversation.id,
                    message_id=message.id,
                    message_type=message.type,
                )
            except Exception:
                logger.warning("Unable to send message notification", exc_info=False)

    threading.Thread(target=_send, daemon=True).start()

def _presign_media_url(key, expires=900):
    if not key:
        return None
    try:
        url = get_s3_client().generate_presigned_url(
            "get_object",
            Params={"Bucket": settings.AWS_S3_BUCKET, "Key": key},
            ExpiresIn=expires,
        )
        return url if isinstance(url, str) else None
    except Exception:
        return None

def _resolve_reply_to(conversation, reply_to_id):
    if not reply_to_id:
        return None
    return Message.objects.filter(id=reply_to_id, conversation=conversation).first()

def _reactions_data(message, viewer):
    grouped = {}
    for r in message.reactions.all():
        entry = grouped.get(r.emoji)
        if not entry:
            entry = {"emoji": r.emoji, "count": 0, "me": False}
            grouped[r.emoji] = entry
        entry["count"] += 1
        if r.user_id == viewer.id:
            entry["me"] = True
    return list(grouped.values())

def message_data(message, viewer):
    receipts = list(message.receipts.all())
    if message.sender_id == viewer.id:
        receipt = next((r for r in receipts if r.user_id != viewer.id), None)
    else:
        receipt = next((r for r in receipts if r.user_id == viewer.id), None)
    media_url = (
        _presign_media_url(message.media_object_key)
        if message.type in ("image", "video", "document") and message.media_object_key
        else None
    )
    return {
        "id": str(message.id),
        "conversation_id": str(message.conversation_id),
        "sender_id": str(message.sender_id),
        "type": message.type,
        "text_body": message.text_body,
        "media_url": media_url,
        "duration_ms": message.duration_ms,
        "transcript": message.transcript,
        "transcript_status": message.transcript_status,
        "transcript_meta": message.transcript_meta,
        "reply_to": {
            "id": str(message.reply_to.id),
            "sender_id": str(message.reply_to.sender_id),
            "type": message.reply_to.type,
            "text_body": message.reply_to.text_body,
            "duration_ms": message.reply_to.duration_ms,
        } if message.reply_to_id and message.reply_to else None,
        "reactions": _reactions_data(message, viewer),
        "sent_at": message.sent_at.isoformat(),
        "received_at": receipt.received_at.isoformat() if receipt and receipt.received_at else None,
        "read_at": receipt.read_at.isoformat() if receipt and receipt.read_at else None,
        "auto_played_at": receipt.auto_played_at.isoformat() if receipt and receipt.auto_played_at else None,
    }

@api_view(["GET", "POST"])
def conversations(request):
    me = profile_for(request)
    if request.method == "GET":
        accepted_pairs = Friendship.objects.filter(Q(user_a=me)|Q(user_b=me), status="accepted").values_list("user_a_id", "user_b_id")
        pair_filter = Q(pk__in=[])
        for first, second in accepted_pairs:
            pair_filter |= Q(user_a_id=first, user_b_id=second)
        latest = Message.objects.filter(conversation_id=OuterRef("pk")).order_by("-sent_at", "-id")
        unread_sq = (
            MessageReceipt.objects.filter(
                message__conversation_id=OuterRef("pk"),
                user=me,
                read_at__isnull=True,
            )
            .values("message__conversation_id")
            .annotate(cnt=Count("id"))
            .values("cnt")[:1]
        )
        items = (Conversation.objects.filter(pair_filter)
                 .select_related("user_a","user_b")
                 .annotate(
                     latest_type=Subquery(latest.values("type")[:1]),
                     latest_text=Subquery(latest.values("text_body")[:1]),
                     latest_sent_at=Subquery(latest.values("sent_at")[:1]),
                     latest_sender=Subquery(latest.values("sender_id")[:1]),
                     unread_count=Coalesce(Subquery(unread_sq, output_field=IntegerField()), 0),
                 )
                 .annotate(activity_at=Coalesce("latest_sent_at", "created_at"))
                 .order_by("-activity_at", "-id"))
        return Response([{
            "id":str(c.id),
            "contact":profile_data(c.user_b if c.user_a_id == me.id else c.user_a),
            "unread_count": int(c.unread_count or 0),
            "last_message": {
                "type":c.latest_type,
                "text_body":c.latest_text if c.latest_type == "text" else "",
                "sent_at":c.latest_sent_at.isoformat(),
                "sender_id":str(uuid.UUID(str(c.latest_sender))),
            } if c.latest_type else None,
        } for c in items])
    data = PhoneInput(data=request.data)
    data.is_valid(raise_exception=True)
    other = get_object_or_404(Profile, phone=data.validated_data["phone"])
    if other.pk == me.pk:
        return Response({"detail":"Choose another user."},status=400)
    a,b = sorted((me,other), key=lambda x:x.id.int)
    if not Friendship.objects.filter(user_a=a, user_b=b, status="accepted").exists():
        return Response({"detail":"Chat is available after the friend request is accepted."}, status=403)
    c, created = Conversation.objects.get_or_create(user_a=a, user_b=b)
    return Response({"id":str(c.id),"contact":profile_data(other)},status=201 if created else 200)

class TranscriptSearchInput(serializers.Serializer):
    q = serializers.CharField(min_length=2, max_length=120)
    before = serializers.UUIDField(required=False)


@api_view(["GET"])
def search_transcripts(request, conversation_id):
    conversation = member_conversation(request, conversation_id)
    query = TranscriptSearchInput(data=request.query_params)
    query.is_valid(raise_exception=True)
    matches = conversation.messages.filter(
        type="voice",
        transcript_status="completed",
        transcript__icontains=query.validated_data["q"],
    )
    before = query.validated_data.get("before")
    if before:
        anchor = get_object_or_404(matches.only("id", "sent_at"), pk=before)
        matches = matches.filter(
            Q(sent_at__lt=anchor.sent_at) | Q(sent_at=anchor.sent_at, id__lt=anchor.id)
        )

    page_size = 25
    rows = list(matches.order_by("-sent_at", "-id").values(
        "id", "sender_id", "sent_at", "duration_ms", "transcript"
    )[:page_size + 1])
    results = [{
        **row,
        "id": str(row["id"]),
        "sender_id": str(row["sender_id"]),
        "sent_at": row["sent_at"].isoformat(),
    } for row in rows[:page_size]]
    return Response({
        "results": results,
        "next_before": results[-1]["id"] if len(rows) > page_size else None,
    })


@api_view(["GET","POST"])
def messages(request, conversation_id):
    c = member_conversation(request,conversation_id)
    me = profile_for(request)
    if request.method == "GET":
        qs = c.messages.select_related("sender", "reply_to").prefetch_related("receipts", "reactions")
        since = request.query_params.get("since")
        before = request.query_params.get("before")
        if since:
            items = list(qs.filter(sent_at__gt=since).order_by("sent_at", "id"))
        else:
            if before:
                parsed_before = parse_datetime(before.replace(" ", "+") if "T" in before else before)
                if not parsed_before:
                    return Response({"detail": "Invalid before timestamp."}, status=400)
                qs = qs.filter(sent_at__lt=parsed_before)
            try:
                limit = min(200, max(1, int(request.query_params.get("limit", 50))))
            except ValueError:
                limit = 50
            items = list(qs.order_by("-sent_at", "-id")[:limit])
            items.reverse()
        return Response([message_data(m, me) for m in items])
    data = TextInput(data=request.data)
    data.is_valid(raise_exception=True)
    recipient = c.user_b if c.user_a_id == me.id else c.user_a
    with transaction.atomic():
        reply_to = _resolve_reply_to(c, data.validated_data.get("reply_to_id"))
        m = Message.objects.create(conversation=c,sender=me,type="text",text_body=data.validated_data["text"],reply_to=reply_to)
        MessageReceipt.objects.create(message=m,user=recipient)
    _push_chat_message(recipient, me, c, m)
    _emit_user_event(recipient.id, {"type": "message.created", "message": message_data(m, recipient)})
    return Response(message_data(m,me),status=201)

@api_view(["POST"])
def mark_read(request, conversation_id, message_id):
    c = member_conversation(request,conversation_id)
    receipt = get_object_or_404(MessageReceipt, message_id=message_id, message__conversation=c,user=profile_for(request))
    now=timezone.now()
    if not receipt.received_at: receipt.received_at=now
    if not receipt.read_at: receipt.read_at=now
    receipt.save(update_fields=["received_at","read_at"])
    _emit_user_event(receipt.message.sender_id, {
        "type": "receipt.updated",
        "conversation_id": str(c.id),
        "message_id": str(receipt.message_id),
        "received_at": receipt.received_at.isoformat() if receipt.received_at else None,
        "read_at": receipt.read_at.isoformat() if receipt.read_at else None,
    })
    return Response({"status":"read"})


class ContactMatchInput(serializers.Serializer):
    phones = serializers.ListField(
        child=serializers.RegexField(regex=r"^\+[1-9]\d{7,14}$", max_length=16),
        allow_empty=True, max_length=2000,
    )

@api_view(["POST"])
def match_contacts(request):
    data = ContactMatchInput(data=request.data)
    data.is_valid(raise_exception=True)
    own = profile_for(request)
    phones = set(data.validated_data["phones"])
    matches = Profile.objects.filter(phone__in=phones).exclude(pk=own.pk)
    relationships = Friendship.objects.filter(Q(user_a=own)|Q(user_b=own), status__in=["pending","accepted"])
    by_other = {}
    for relationship in relationships:
        other_id = relationship.user_b_id if relationship.user_a_id == own.id else relationship.user_a_id
        by_other[other_id] = ("friends" if relationship.status == "accepted" else
                              "outgoing" if relationship.requested_by_id == own.id else "incoming")
    return Response({"matches": [{**profile_data(item), "relationship":by_other.get(item.id, "none")} for item in matches]})


@api_view(["POST"])
@permission_classes([AllowAny])
def demo_login(request):
    # This bypass is explicitly limited to the local development configuration.
    if not settings.DEBUG or not settings.ENABLE_DEMO_LOGIN:
        return Response({"detail": "Not found."}, status=404)
    data = OTPInput(data=request.data)
    data.is_valid(raise_exception=True)
    phone, code = data.validated_data["phone"], data.validated_data["code"]
    if code != "1234":
        return Response({"detail": "Invalid verification code."}, status=400)
    with transaction.atomic():
        user, created = get_user_model().objects.get_or_create(username=phone)
        if created:
            user.set_unusable_password()
            user.save(update_fields=["password"])
        profile, _ = Profile.objects.get_or_create(user=user, defaults={"phone":phone})
        token, _ = Token.objects.get_or_create(user=user)
    return Response({"token":token.key,"user":profile_data(profile)})


class DeviceTokenInput(serializers.Serializer):
    token = serializers.CharField(max_length=4096, trim_whitespace=True)

@api_view(["POST", "DELETE"])
def android_device(request):
    data = DeviceTokenInput(data=request.data)
    data.is_valid(raise_exception=True)
    token = data.validated_data["token"]
    if request.method == "DELETE":
        AndroidDevice.objects.filter(token=token, user=profile_for(request)).delete()
        return Response(status=204)
    AndroidDevice.objects.update_or_create(token=token, defaults={"user":profile_for(request)})
    return Response({"status":"registered"})

@api_view(["POST"])
def test_notification(request):
    data = DeviceTokenInput(data=request.data)
    data.is_valid(raise_exception=True)
    device = get_object_or_404(AndroidDevice, token=data.validated_data["token"], user=profile_for(request))
    try:
        send_test_notification(device.token)
    except Exception:
        # Do not disclose credentials, tokens or provider exception details.
        return Response({"detail":"FCM could not send the test notification. Check backend Firebase configuration."}, status=502)
    return Response({"status":"sent"})


def _friendship_pair(first, second):
    return sorted((first, second), key=lambda profile: profile.id.int)

def _notify_request(recipient, sender):
    tokens = list(AndroidDevice.objects.filter(user=recipient).values_list("token", flat=True))
    if not tokens:
        return
    def _send():
        for token in tokens:
            try:
                send_friend_request(token, sender.phone)
            except Exception:
                logger.warning("Unable to send friend request push", exc_info=False)
    threading.Thread(target=_send, daemon=True).start()

@api_view(["GET", "POST"])
def friend_requests(request):
    me = profile_for(request)
    if request.method == "GET":
        items = Friendship.objects.filter(Q(user_a=me)|Q(user_b=me), status="pending").select_related("requested_by","user_a","user_b")
        return Response({
            "incoming":[{"id":str(item.id), "sender":profile_data(item.requested_by)} for item in items if item.requested_by_id != me.id],
            "outgoing":[{"id":str(item.id), "recipient":profile_data(item.user_b if item.user_a_id == me.id else item.user_a)} for item in items if item.requested_by_id == me.id],
        })
    data = PhoneInput(data=request.data)
    data.is_valid(raise_exception=True)
    other = get_object_or_404(Profile, phone=data.validated_data["phone"])
    if other.id == me.id:
        return Response({"detail":"You cannot add yourself."}, status=400)
    a, b = _friendship_pair(me, other)
    should_notify = False
    with transaction.atomic():
        friendship, created = Friendship.objects.select_for_update().get_or_create(user_a=a, user_b=b, defaults={"requested_by":me})
        if friendship.status == "accepted":
            return Response({"status":"friends"})
        if not created and friendship.status == "pending":
            if friendship.requested_by_id != me.id:
                return Response({"status":"incoming", "id":str(friendship.id)})
            return Response({"status":"outgoing", "id":str(friendship.id)})
        if not created:
            friendship.requested_by = me
            friendship.status = "pending"
            friendship.save(update_fields=["requested_by", "status", "updated_at"])
        should_notify = True
    if should_notify:
        _notify_request(other, me)
        _emit_user_event(other.id, {"type": "friend_request.updated"})
    return Response({"status":"outgoing", "id":str(friendship.id)}, status=201)

@api_view(["POST"])
def respond_friend_request(request, friendship_id):
    me = profile_for(request)
    action = request.data.get("action")
    if action not in ("accept", "decline"):
        return Response({"detail":"Choose accept or decline."}, status=400)
    with transaction.atomic():
        item = get_object_or_404(Friendship.objects.select_for_update().filter(Q(user_a=me)|Q(user_b=me)), pk=friendship_id)
        if item.requested_by_id == me.id or item.status != "pending":
            return Response({"detail":"This request cannot be answered."}, status=400)
        item.status = "accepted" if action == "accept" else "rejected"
        item.save(update_fields=["status","updated_at"])
    _emit_user_event(item.requested_by_id, {"type": "friend_request.updated", "status": item.status})
    return Response({"status":item.status})


class TalkieDuration(serializers.Serializer):
    duration_ms = serializers.IntegerField(min_value=1, max_value=180000)
    reply_to_id = serializers.UUIDField(required=False, allow_null=True)

@api_view(["POST"])
def send_talkie_message(request, conversation_id):
    c = member_conversation(request, conversation_id)
    me = profile_for(request)
    audio = request.FILES.get("audio")
    if not audio or audio.size <= 0 or audio.size > 10 * 1024 * 1024:
        return Response({"detail":"Provide an audio recording up to 10 MB."}, status=400)
    if audio.content_type not in ("audio/mp4", "audio/m4a", "audio/x-m4a", "audio/aac", "application/octet-stream"):
        return Response({"detail":"Unsupported audio format."}, status=400)
    data = TalkieDuration(data=request.data)
    data.is_valid(raise_exception=True)
    recipient = c.user_b if c.user_a_id == me.id else c.user_a
    key = "talkies/" + str(c.id) + "/" + str(uuid.uuid4()) + ".m4a"
    stt_temp_path = None
    if settings.STT_ENABLED:
        audio.seek(0)
        with tempfile.NamedTemporaryFile(suffix=".m4a", delete=False) as tmp:
            for chunk in audio.chunks():
                tmp.write(chunk)
            stt_temp_path = tmp.name
        audio.seek(0)
    try:
        get_s3_client().upload_fileobj(audio, settings.AWS_S3_BUCKET, key, ExtraArgs={"ContentType":"audio/mp4"})
    except Exception:
        if stt_temp_path:
            try: os.remove(stt_temp_path)
            except OSError: pass
        logger.warning("Unable to upload Talkie to storage", exc_info=False)
        return Response({"detail":"Unable to upload the Talkie."}, status=502)
    with transaction.atomic():
        reply_to = _resolve_reply_to(c, data.validated_data.get("reply_to_id"))
        message = Message.objects.create(
            conversation=c,
            sender=me,
            type="voice",
            media_object_key=key,
            duration_ms=data.validated_data["duration_ms"],
            reply_to=reply_to,
            transcript_status="pending" if stt_temp_path else "none",
        )
        MessageReceipt.objects.create(message=message, user=recipient)
    if stt_temp_path:
        enqueue_talkie_transcription(message.id, stt_temp_path, message.duration_ms)
    presigned_url = None
    try:
        presigned_url = get_s3_client().generate_presigned_url("get_object", Params={"Bucket": settings.AWS_S3_BUCKET, "Key": key}, ExpiresIn=300)
    except Exception:
        logger.warning("Unable to presign Talkie URL for push", exc_info=False)
    tokens = list(AndroidDevice.objects.filter(user=recipient).values_list("token", flat=True))
    if tokens:
        def _push_talkie():
            for token in tokens:
                try:
                    send_talkie(token, message.id, conversation_id=c.id, url=presigned_url, duration_ms=message.duration_ms)
                except Exception:
                    logger.warning("Unable to send Talkie notification", exc_info=False)
        threading.Thread(target=_push_talkie, daemon=True).start()
    _emit_user_event(recipient.id, {"type": "message.created", "message": message_data(message, recipient)})
    return Response(message_data(message, me), status=201)

@api_view(["GET"])
def talkie_playback(request, conversation_id, message_id):
    conversation = member_conversation(request, conversation_id)
    message = get_object_or_404(Message, id=message_id, conversation=conversation, type="voice")
    try:
        url = get_s3_client().generate_presigned_url("get_object", Params={"Bucket":settings.AWS_S3_BUCKET, "Key":message.media_object_key}, ExpiresIn=300)
    except Exception:
        logger.warning("Unable to generate Talkie playback link", exc_info=False)
        return Response({"detail":"Unable to play this Talkie."}, status=502)
    return Response({"url":url, "duration_ms":message.duration_ms})

@api_view(["GET"])
def pending_talkies(request):
    me = profile_for(request)
    accepted_pairs = set(
        Friendship.objects.filter(Q(user_a=me) | Q(user_b=me), status="accepted").values_list("user_a_id", "user_b_id")
    )
    receipts = (
        MessageReceipt.objects.filter(user=me, auto_played_at__isnull=True, message__type="voice")
        .select_related("message__conversation")
        .order_by("message__sent_at")
    )
    output = []
    s3 = get_s3_client()
    for receipt in receipts:
        conversation = receipt.message.conversation
        if (conversation.user_a_id, conversation.user_b_id) in accepted_pairs:
            item = {
                "id": str(receipt.message_id),
                "conversation_id": str(conversation.id),
                "duration_ms": receipt.message.duration_ms,
            }
            try:
                url = s3.generate_presigned_url("get_object", Params={"Bucket": settings.AWS_S3_BUCKET, "Key": receipt.message.media_object_key}, ExpiresIn=300)
                if isinstance(url, str):
                    item["url"] = url
            except Exception:
                logger.warning("Unable to presign pending Talkie URL", exc_info=False)
            output.append(item)
    return Response(output)

@api_view(["POST"])
def mark_talkie_played(request, conversation_id, message_id):
    c = member_conversation(request, conversation_id)
    receipt = get_object_or_404(
        MessageReceipt.objects.select_related("message"),
        message_id=message_id,
        message__conversation=c,
        message__type="voice",
        user=profile_for(request),
    )
    if receipt.auto_played_at is None:
        receipt.auto_played_at = timezone.now()
        receipt.save(update_fields=["auto_played_at"])
        _emit_user_event(receipt.message.sender_id, {
            "type": "receipt.updated",
            "conversation_id": str(c.id),
            "message_id": str(receipt.message_id),
            "auto_played_at": receipt.auto_played_at.isoformat(),
        })
    return Response({"status":"played"})

class MediaInput(serializers.Serializer):
    type = serializers.ChoiceField(choices=["image", "video", "document"])
    key = serializers.CharField(max_length=512, required=False, allow_blank=True, default="")
    text_body = serializers.CharField(max_length=1000, required=False, allow_blank=True, default="")
    duration_ms = serializers.IntegerField(min_value=1, max_value=600000, required=False, allow_null=True)
    reply_to_id = serializers.UUIDField(required=False, allow_null=True)

class PresignMediaInput(serializers.Serializer):
    type = serializers.ChoiceField(choices=["image", "video", "document"])
    filename = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")
    content_type = serializers.CharField(max_length=120, required=False, allow_blank=True, default="application/octet-stream")
    size_bytes = serializers.IntegerField(min_value=1, max_value=50 * 1024 * 1024, required=False, allow_null=True)

ALLOWED_MEDIA_TYPES = {
    "image": ("image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif", "application/octet-stream"),
    "video": ("video/mp4", "video/quicktime", "video/3gpp", "video/webm", "application/octet-stream"),
}

def _validated_media_ext(filename, media_type):
    _, ext = os.path.splitext(filename or "")
    ext = re.sub(r"[^a-zA-Z0-9.]", "", ext)[:10]
    if not ext:
        ext = ".jpg" if media_type == "image" else ".mp4" if media_type == "video" else ".bin"
    return ext

@api_view(["POST"])
def presign_media_upload(request, conversation_id):
    c = member_conversation(request, conversation_id)
    data = PresignMediaInput(data=request.data)
    data.is_valid(raise_exception=True)
    media_type = data.validated_data["type"]
    max_bytes = 50 * 1024 * 1024 if media_type == "video" else 15 * 1024 * 1024
    size_bytes = data.validated_data.get("size_bytes")
    if size_bytes is not None and size_bytes > max_bytes:
        limit_mb = 50 if media_type == "video" else 15
        return Response({"detail": f"Provide a file up to {limit_mb} MB."}, status=400)
    content_type = (data.validated_data.get("content_type") or "application/octet-stream").lower()
    if media_type in ALLOWED_MEDIA_TYPES and content_type not in ALLOWED_MEDIA_TYPES[media_type]:
        return Response({"detail": f"Unsupported {media_type} format."}, status=400)
    if media_type == "document" and not content_type.startswith(("application/", "text/", "audio/", "image/", "video/")):
        return Response({"detail": "Unsupported file format."}, status=400)
    ext = _validated_media_ext(data.validated_data.get("filename"), media_type)
    key = f"media/{c.id}/{uuid.uuid4()}{ext}"
    try:
        upload_url = get_s3_client().generate_presigned_url(
            "put_object",
            Params={"Bucket": settings.AWS_S3_BUCKET, "Key": key, "ContentType": content_type},
            ExpiresIn=900,
        )
    except Exception:
        logger.warning("Unable to presign media upload URL", exc_info=False)
        return Response({"detail": "Unable to prepare media upload."}, status=502)
    return Response({"upload_url": upload_url, "key": key, "content_type": content_type})

@api_view(["POST"])
def send_media_message(request, conversation_id):
    c = member_conversation(request, conversation_id)
    me = profile_for(request)
    data = MediaInput(data=request.data)
    data.is_valid(raise_exception=True)
    media_type = data.validated_data["type"]
    provided_key = (data.validated_data.get("key") or "").strip()
    text_body = (data.validated_data.get("text_body") or "").strip()

    if provided_key:
        expected_prefix = f"media/{c.id}/"
        if not provided_key.startswith(expected_prefix) or ".." in provided_key:
            return Response({"detail": "Invalid media key."}, status=400)
        key = provided_key
    else:
        upload = request.FILES.get("file")
        max_bytes = 50 * 1024 * 1024 if media_type == "video" else 15 * 1024 * 1024
        if not upload or upload.size <= 0 or upload.size > max_bytes:
            limit_mb = 50 if media_type == "video" else 15
            return Response({"detail": f"Provide a file up to {limit_mb} MB."}, status=400)
        content_type = (upload.content_type or "application/octet-stream").lower()
        if media_type in ALLOWED_MEDIA_TYPES and content_type not in ALLOWED_MEDIA_TYPES[media_type]:
            return Response({"detail": f"Unsupported {media_type} format."}, status=400)
        if media_type == "document" and not (
            content_type.startswith(("application/", "text/", "audio/", "image/", "video/"))
        ):
            return Response({"detail": "Unsupported file format."}, status=400)
        ext = _validated_media_ext(upload.name, media_type)
        key = f"media/{c.id}/{uuid.uuid4()}{ext}"
        try:
            get_s3_client().upload_fileobj(
                upload,
                settings.AWS_S3_BUCKET,
                key,
                ExtraArgs={"ContentType": content_type},
            )
        except Exception:
            logger.warning("Unable to upload media to storage", exc_info=False)
            return Response({"detail": "Unable to upload this file."}, status=502)
        if not text_body and media_type == "document" and upload.name:
            text_body = os.path.basename(upload.name)[:200]
    recipient = c.user_b if c.user_a_id == me.id else c.user_a
    with transaction.atomic():
        reply_to = _resolve_reply_to(c, data.validated_data.get("reply_to_id"))
        message = Message.objects.create(
            conversation=c,
            sender=me,
            type=media_type,
            text_body=text_body,
            media_object_key=key,
            duration_ms=data.validated_data.get("duration_ms"),
            reply_to=reply_to,
        )
        MessageReceipt.objects.create(message=message, user=recipient)
    _push_chat_message(recipient, me, c, message)
    _emit_user_event(recipient.id, {"type": "message.created", "message": message_data(message, recipient)})
    return Response(message_data(message, me), status=201)

@api_view(["GET"])
def media_url(request, conversation_id, message_id):
    conversation = member_conversation(request, conversation_id)
    message = get_object_or_404(
        Message,
        id=message_id,
        conversation=conversation,
        type__in=("image", "video", "document"),
    )
    url = _presign_media_url(message.media_object_key)
    if not url:
        return Response({"detail": "Unable to access this media."}, status=502)
    return Response({"url": url, "type": message.type, "duration_ms": message.duration_ms})

@api_view(["POST"])
def react_to_message(request, conversation_id, message_id):
    c = member_conversation(request, conversation_id)
    me = profile_for(request)
    message = get_object_or_404(Message.objects.prefetch_related("reactions"), id=message_id, conversation=c)
    emoji = str(request.data.get("emoji") or "").strip()[:16]
    if not emoji:
        MessageReaction.objects.filter(message=message, user=me).delete()
    else:
        existing = MessageReaction.objects.filter(message=message, user=me).first()
        if existing and existing.emoji == emoji:
            existing.delete()
        elif existing:
            existing.emoji = emoji
            existing.save(update_fields=["emoji", "created_at"])
        else:
            MessageReaction.objects.create(message=message, user=me, emoji=emoji)
    message = Message.objects.prefetch_related("reactions").get(pk=message.pk)
    other = c.user_b if c.user_a_id == me.id else c.user_a
    _emit_user_event(other.id, {
        "type": "message.reacted",
        "conversation_id": str(c.id),
        "message_id": str(message.id),
        "reactions": _reactions_data(message, other),
    })
    return Response({"message_id": str(message.id), "reactions": _reactions_data(message, me)})



@api_view(["POST"])
def send_ping(request, conversation_id):
    c = member_conversation(request, conversation_id)
    me = profile_for(request)
    recipient = c.user_b if c.user_a_id == me.id else c.user_a
    cutoff = timezone.now() - timedelta(seconds=10)
    if c.messages.filter(sender=me, type="ping", sent_at__gte=cutoff).exists():
        return Response({"detail": "You just pinged them — wait a few seconds."}, status=429)
    with transaction.atomic():
        m = Message.objects.create(conversation=c, sender=me, type="ping", text_body="Ping")
        MessageReceipt.objects.create(message=m, user=recipient)
    _push_chat_message(recipient, me, c, m)
    _emit_user_event(recipient.id, {"type": "message.created", "message": message_data(m, recipient)})
    return Response(message_data(m, me), status=201)
