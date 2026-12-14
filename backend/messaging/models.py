import uuid

from django.conf import settings
from django.db import models
from django.db.models import F, Q

class Profile(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="profile")
    phone = models.CharField(max_length=16, unique=True)
    name = models.CharField(max_length=80, blank=True)

class Conversation(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user_a = models.ForeignKey(Profile, on_delete=models.CASCADE, related_name="conversations_a")
    user_b = models.ForeignKey(Profile, on_delete=models.CASCADE, related_name="conversations_b")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=~Q(user_a=F("user_b")), name="different_participants"),
            models.UniqueConstraint(fields=["user_a", "user_b"], name="unique_direct_conversation"),
        ]

class Message(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    conversation = models.ForeignKey(Conversation, on_delete=models.CASCADE, related_name="messages")
    sender = models.ForeignKey(Profile, on_delete=models.CASCADE, related_name="sent_messages")
    type = models.CharField(max_length=12, choices=[(x,x) for x in ("text","voice","image","video","document","ping")])
    text_body = models.TextField(blank=True)
    media_object_key = models.TextField(blank=True)
    duration_ms = models.PositiveIntegerField(null=True, blank=True)
    reply_to = models.ForeignKey("self", null=True, blank=True, on_delete=models.SET_NULL, related_name="replies")
    transcript = models.TextField(blank=True)
    transcript_status = models.CharField(max_length=16, choices=[(x, x) for x in ("none", "pending", "completed", "no_speech", "failed")], default="none")
    transcript_meta = models.JSONField(null=True, blank=True)
    sent_at = models.DateTimeField(auto_now_add=True)

class MessageReceipt(models.Model):
    message = models.ForeignKey(Message, on_delete=models.CASCADE, related_name="receipts")
    user = models.ForeignKey(Profile, on_delete=models.CASCADE)
    received_at = models.DateTimeField(null=True, blank=True)
    read_at = models.DateTimeField(null=True, blank=True)
    auto_played_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["message", "user"], name="unique_message_receipt")]

class MessageReaction(models.Model):
    message = models.ForeignKey(Message, on_delete=models.CASCADE, related_name="reactions")
    user = models.ForeignKey(Profile, on_delete=models.CASCADE)
    emoji = models.CharField(max_length=16)
    created_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["message", "user"], name="unique_message_reaction")]


class AndroidDevice(models.Model):
    user = models.ForeignKey(Profile, on_delete=models.CASCADE, related_name="android_devices")
    token = models.CharField(max_length=4096, unique=True)
    updated_at = models.DateTimeField(auto_now=True)


class Friendship(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user_a = models.ForeignKey(Profile, on_delete=models.CASCADE, related_name="friendships_a")
    user_b = models.ForeignKey(Profile, on_delete=models.CASCADE, related_name="friendships_b")
    requested_by = models.ForeignKey(Profile, on_delete=models.CASCADE, related_name="friend_requests_sent")
    status = models.CharField(max_length=12, choices=[("pending","Pending"), ("accepted","Accepted"), ("rejected","Rejected")], default="pending")
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=~Q(user_a=F("user_b")), name="friendship_different_users"),
            models.CheckConstraint(condition=Q(requested_by=F("user_a")) | Q(requested_by=F("user_b")), name="friendship_requester_is_member"),
            models.UniqueConstraint(fields=["user_a","user_b"], name="unique_friendship_pair"),
        ]
