from django.test import TransactionTestCase
from types import SimpleNamespace
from unittest.mock import patch
from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient
from .models import AndroidDevice, Friendship, Profile

@override_settings(ALLOWED_HOSTS=["testserver"])
class FlowTests(TestCase):
    def setUp(self):
        self.client = APIClient()

    @patch("messaging.views.verify_service")
    def test_otp(self, service):
        service.return_value.verifications.create.return_value = SimpleNamespace(status="pending")
        service.return_value.verification_checks.create.return_value = SimpleNamespace(status="approved")
        self.assertEqual(self.client.post("/api/auth/send-otp/", {"phone":"+15555550101"}).status_code, 200)
        response = self.client.post("/api/auth/verify-otp/", {"phone":"+15555550101","code":"123456"})
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data["token"])

    @patch("messaging.views.verify_service")
    def test_invalid_otp(self, service):
        service.return_value.verification_checks.create.return_value = SimpleNamespace(status="pending")
        response = self.client.post("/api/auth/verify-otp/", {"phone":"+15555550102","code":"123456"})
        self.assertEqual(response.status_code, 400)
        self.assertFalse(get_user_model().objects.filter(username="+15555550102").exists())

    def test_messages_are_private_to_conversation_members(self):
        User = get_user_model()
        u1 = User.objects.create_user(username="+15555550101")
        u2 = User.objects.create_user(username="+15555550102")
        outsider = User.objects.create_user(username="+15555550103")
        p1 = Profile.objects.create(user=u1, phone=u1.username)
        p2 = Profile.objects.create(user=u2, phone=u2.username)
        first, second = sorted((p1,p2), key=lambda p:p.id.int)
        Friendship.objects.create(user_a=first, user_b=second, requested_by=p1, status="accepted")
        Profile.objects.create(user=outsider, phone=outsider.username)
        self.client.force_authenticate(user=u1)
        conversation = self.client.post("/api/conversations/", {"phone":p2.phone}, format="json")
        cid = conversation.data["id"]
        message = self.client.post("/api/conversations/" + cid + "/messages/", {"text":"Hello"}, format="json")
        self.assertEqual(message.status_code, 201)
        self.client.force_authenticate(user=outsider)
        self.assertEqual(self.client.get("/api/conversations/" + cid + "/messages/").status_code, 404)
        self.client.force_authenticate(user=u2)
        self.assertEqual(self.client.post("/api/conversations/" + cid + "/messages/" + message.data["id"] + "/read/").status_code, 200)
        self.assertIsNotNone(self.client.get("/api/conversations/" + cid + "/messages/").data[0]["read_at"])

    def test_contact_matching_requires_authentication_and_excludes_self(self):
        User = get_user_model()
        one = User.objects.create_user(username="+15555550110")
        two = User.objects.create_user(username="+15555550111")
        Profile.objects.create(user=one, phone=one.username)
        Profile.objects.create(user=two, phone=two.username)
        payload = {"phones": [one.username, two.username, "+15555550112"]}
        self.assertEqual(self.client.post("/api/contacts/match/", payload, format="json").status_code, 401)
        self.client.force_authenticate(user=one)
        result = self.client.post("/api/contacts/match/", payload, format="json")
        self.assertEqual(result.status_code, 200)
        self.assertEqual([entry["phone"] for entry in result.data["matches"]], [two.username])


    @override_settings(DEBUG=True, ENABLE_DEMO_LOGIN=True)
    @patch("messaging.views.verify_service")
    def test_demo_otp_for_entered_phone_without_twilio(self, service):
        phone = "+919876543210"
        result = self.client.post("/api/auth/demo-login/", {"phone":phone, "code":"1234"}, format="json")
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.data["user"]["phone"], phone)
        self.assertTrue(result.data["token"])
        service.assert_not_called()

    @override_settings(DEBUG=True, ENABLE_DEMO_LOGIN=True)
    def test_demo_otp_rejects_wrong_code(self):
        result = self.client.post("/api/auth/demo-login/", {"phone":"+919876543210", "code":"9999"}, format="json")
        self.assertEqual(result.status_code, 400)
        self.assertFalse(Profile.objects.filter(phone="+919876543210").exists())

    @override_settings(DEBUG=False, ENABLE_DEMO_LOGIN=True)
    def test_demo_login_disabled_when_debug_off(self):
        result = self.client.post("/api/auth/demo-login/", {"phone":"+919876543210", "code":"1234"}, format="json")
        self.assertEqual(result.status_code, 404)

    @override_settings(DEBUG=True, ENABLE_DEMO_LOGIN=False)
    def test_demo_login_disabled_without_explicit_switch(self):
        result = self.client.post("/api/auth/demo-login/", {"phone":"+919876543210", "code":"1234"}, format="json")
        self.assertEqual(result.status_code, 404)

    @override_settings(DEBUG=True, ENABLE_DEMO_LOGIN=True)
    def test_demo_accounts_can_exchange_messages(self):
        a = self.client.post("/api/auth/demo-login/", {"phone":"+15555550101","code":"1234"}, format="json").data
        b = self.client.post("/api/auth/demo-login/", {"phone":"+15555550102","code":"1234"}, format="json").data
        self.client.credentials(HTTP_AUTHORIZATION="Token " + a["token"])
        self.client.post("/api/friend-requests/", {"phone":"+15555550102"}, format="json")
        self.client.credentials(HTTP_AUTHORIZATION="Token " + b["token"])
        incoming = self.client.get("/api/friend-requests/").data["incoming"][0]["id"]
        self.client.post("/api/friend-requests/" + incoming + "/respond/", {"action":"accept"}, format="json")
        self.client.credentials(HTTP_AUTHORIZATION="Token " + a["token"])
        conversation = self.client.post("/api/conversations/", {"phone":"+15555550102"}, format="json")
        self.assertEqual(conversation.status_code, 201)
        cid = conversation.data["id"]
        sent = self.client.post("/api/conversations/" + cid + "/messages/", {"text":"Hello"}, format="json")
        self.assertEqual(sent.status_code, 201)
        self.client.credentials(HTTP_AUTHORIZATION="Token " + b["token"])
        receiver_chats = self.client.get("/api/conversations/")
        self.assertEqual(receiver_chats.status_code, 200)
        self.assertEqual(len(receiver_chats.data), 1)
        self.assertEqual(receiver_chats.data[0]["id"], cid)
        self.assertEqual(receiver_chats.data[0]["contact"]["phone"], "+15555550101")
        received = self.client.get("/api/conversations/" + cid + "/messages/")
        self.assertEqual(received.data[0]["text_body"], "Hello")

    @override_settings(AWS_REGION="us-east-1", AWS_S3_BUCKET="test-bucket")
    @patch("messaging.management.commands.check_s3.get_s3_client")
    def test_s3_check_uses_configured_bucket(self, get_client):
        from django.core.management import call_command
        from io import StringIO
        get_client.return_value.head_bucket.return_value = {}
        output = StringIO()
        call_command("check_s3", stdout=output)
        get_client.return_value.head_bucket.assert_called_once_with(Bucket="test-bucket")
        self.assertIn("access confirmed", output.getvalue())

    @patch("messaging.views.send_test_notification")
    def test_device_registration_and_test_notification_are_user_scoped(self, send):
        User = get_user_model()
        first = User.objects.create_user(username="+15555550121")
        other = User.objects.create_user(username="+15555550122")
        Profile.objects.create(user=first, phone=first.username)
        Profile.objects.create(user=other, phone=other.username)
        self.assertEqual(self.client.post("/api/notifications/android-device/", {"token":"fcm-test"}, format="json").status_code, 401)
        self.client.force_authenticate(user=first)
        self.assertEqual(self.client.post("/api/notifications/android-device/", {"token":"fcm-test"}, format="json").status_code, 200)
        self.client.force_authenticate(user=other)
        self.assertEqual(self.client.post("/api/notifications/test/", {"token":"fcm-test"}, format="json").status_code, 404)
        send.assert_not_called()
        self.client.force_authenticate(user=first)
        self.assertEqual(self.client.post("/api/notifications/test/", {"token":"fcm-test"}, format="json").status_code, 200)
        send.assert_called_once_with("fcm-test")
        self.assertEqual(self.client.delete("/api/notifications/android-device/", {"token":"fcm-test"}, format="json").status_code, 204)
        self.assertEqual(self.client.post("/api/notifications/test/", {"token":"fcm-test"}, format="json").status_code, 404)


    @patch("messaging.views.send_friend_request")
    def test_friend_request_notifies_then_enables_chat_on_accept(self, send):
        User = get_user_model()
        sender = User.objects.create_user(username="+15555550131")
        recipient = User.objects.create_user(username="+15555550132")
        outsider = User.objects.create_user(username="+15555550133")
        sender_profile = Profile.objects.create(user=sender, phone=sender.username)
        recipient_profile = Profile.objects.create(user=recipient, phone=recipient.username)
        Profile.objects.create(user=outsider, phone=outsider.username)
        AndroidDevice.objects.create(user=recipient_profile, token="receiver-test-token")
        self.client.force_authenticate(user=sender)
        self.assertEqual(self.client.post("/api/conversations/", {"phone":recipient.username}, format="json").status_code, 403)
        sent = self.client.post("/api/friend-requests/", {"phone":recipient.username}, format="json")
        self.assertEqual(sent.status_code, 201)
        send.assert_called_once_with("receiver-test-token", sender.username)
        duplicate = self.client.post("/api/friend-requests/", {"phone":recipient.username}, format="json")
        self.assertEqual(duplicate.status_code, 200)
        send.assert_called_once()
        self.assertEqual(self.client.post("/api/conversations/", {"phone":recipient.username}, format="json").status_code, 403)
        fid = sent.data["id"]
        self.client.force_authenticate(user=outsider)
        self.assertEqual(self.client.post("/api/friend-requests/" + fid + "/respond/", {"action":"accept"}, format="json").status_code, 404)
        self.client.force_authenticate(user=sender)
        self.assertEqual(self.client.post("/api/friend-requests/" + fid + "/respond/", {"action":"accept"}, format="json").status_code, 400)
        self.client.force_authenticate(user=recipient)
        self.assertEqual(len(self.client.get("/api/friend-requests/").data["incoming"]), 1)
        self.assertEqual(self.client.post("/api/friend-requests/" + fid + "/respond/", {"action":"accept"}, format="json").status_code, 200)
        self.assertEqual(self.client.post("/api/conversations/", {"phone":sender.username}, format="json").status_code, 201)
        self.client.force_authenticate(user=sender)
        self.assertEqual(self.client.post("/api/conversations/", {"phone":recipient.username}, format="json").status_code, 200)
        result = self.client.post("/api/contacts/match/", {"phones":[recipient.username]}, format="json")
        self.assertEqual(result.data["matches"][0]["relationship"], "friends")

    def test_unaccepted_existing_conversation_is_not_accessible(self):
        from .models import Conversation
        User = get_user_model()
        u1=User.objects.create_user(username="+15555550141")
        u2=User.objects.create_user(username="+15555550142")
        p1=Profile.objects.create(user=u1, phone=u1.username)
        p2=Profile.objects.create(user=u2, phone=u2.username)
        a,b=sorted((p1,p2), key=lambda p:p.id.int)
        conversation=Conversation.objects.create(user_a=a,user_b=b)
        self.client.force_authenticate(user=u1)
        self.assertEqual(self.client.get("/api/conversations/").data, [])
        self.assertEqual(self.client.get("/api/conversations/" + str(conversation.id) + "/messages/").status_code, 403)


    @patch("messaging.views.send_friend_request", side_effect=RuntimeError("FCM unavailable"))
    def test_request_remains_visible_if_push_fails(self, send):
        User = get_user_model()
        sender = User.objects.create_user(username="+15555550151")
        recipient = User.objects.create_user(username="+15555550152")
        Profile.objects.create(user=sender, phone=sender.username)
        target = Profile.objects.create(user=recipient, phone=recipient.username)
        AndroidDevice.objects.create(user=target, token="unavailable-test-token")
        self.client.force_authenticate(user=sender)
        response = self.client.post("/api/friend-requests/", {"phone":recipient.username}, format="json")
        self.assertEqual(response.status_code, 201)
        self.client.force_authenticate(user=recipient)
        self.assertEqual(len(self.client.get("/api/friend-requests/").data["incoming"]), 1)
        self.assertEqual(self.client.post("/api/friend-requests/" + response.data["id"] + "/respond/", {"action":"decline"}, format="json").data["status"], "rejected")
        self.assertEqual(self.client.post("/api/conversations/", {"phone":sender.username}, format="json").status_code, 403)


    @override_settings(AWS_S3_BUCKET="test-talkie-bucket")
    @patch("messaging.views.send_talkie")
    @patch("messaging.views.get_s3_client")
    def test_talkie_upload_playback_and_recipient_queue(self, s3, push):
        from django.core.files.uploadedfile import SimpleUploadedFile
        User = get_user_model()
        sender = User.objects.create_user(username="+15555550301")
        receiver = User.objects.create_user(username="+15555550302")
        stranger = User.objects.create_user(username="+15555550303")
        a = Profile.objects.create(user=sender, phone=sender.username)
        b = Profile.objects.create(user=receiver, phone=receiver.username)
        Profile.objects.create(user=stranger, phone=stranger.username)
        first,second=sorted((a,b), key=lambda x:x.id.int)
        Friendship.objects.create(user_a=first,user_b=second,requested_by=a,status="accepted")
        AndroidDevice.objects.create(user=b,token="test-device")
        self.client.force_authenticate(user=sender)
        cid=self.client.post("/api/conversations/",{"phone":b.phone},format="json").data["id"]
        audio=SimpleUploadedFile("clip.m4a",b"fake-audio",content_type="audio/mp4")
        result=self.client.post("/api/conversations/"+cid+"/talkies/",{"audio":audio,"duration_ms":"1200"},format="multipart")
        self.assertEqual(result.status_code,201)
        self.assertEqual(result.data["type"],"voice")
        self.assertEqual(result.data["duration_ms"],1200)
        s3.return_value.upload_fileobj.assert_called_once()
        self.assertEqual(push.call_args.args[0], "test-device"); self.assertEqual(str(push.call_args.args[1]), result.data["id"])
        mid=result.data["id"]
        self.client.force_authenticate(user=stranger)
        self.assertEqual(self.client.get("/api/conversations/"+cid+"/talkies/"+mid+"/playback/").status_code,404)
        self.client.force_authenticate(user=receiver)
        self.assertEqual(len(self.client.get("/api/talkies/pending/").data),1)
        s3.return_value.generate_presigned_url.return_value="https://test.invalid/signed"
        self.assertEqual(self.client.get("/api/conversations/"+cid+"/talkies/"+mid+"/playback/").data["url"],"https://test.invalid/signed")
        self.assertEqual(self.client.post("/api/conversations/"+cid+"/talkies/"+mid+"/played/").status_code,200)
        self.assertEqual(self.client.get("/api/talkies/pending/").data,[])


    def test_conversations_show_latest_activity_for_recipient(self):
        from datetime import timedelta
        from django.utils import timezone
        from .models import Conversation, Message
        User = get_user_model()
        me=User.objects.create_user(username="+15555550401")
        first=User.objects.create_user(username="+15555550402")
        second=User.objects.create_user(username="+15555550403")
        mine=Profile.objects.create(user=me,phone=me.username)
        one=Profile.objects.create(user=first,phone=first.username)
        two=Profile.objects.create(user=second,phone=second.username)
        def conversation_for(other):
            a,b=sorted((mine,other),key=lambda person:person.id.int)
            Friendship.objects.create(user_a=a,user_b=b,requested_by=mine,status="accepted")
            return Conversation.objects.create(user_a=a,user_b=b)
        older=conversation_for(one)
        newer=conversation_for(two)
        old_message=Message.objects.create(conversation=older,sender=one,type="text",text_body="Earlier")
        voice=Message.objects.create(conversation=newer,sender=two,type="voice",media_object_key="private/audio.m4a",duration_ms=1200)
        Message.objects.filter(pk=old_message.pk).update(sent_at=timezone.now()-timedelta(minutes=5))
        self.client.force_authenticate(user=me)
        response=self.client.get("/api/conversations/")
        self.assertEqual(response.status_code,200)
        self.assertEqual([item["id"] for item in response.data],[str(newer.id),str(older.id)])
        self.assertEqual(response.data[0]["last_message"]["type"],"voice")
        self.assertEqual(response.data[0]["last_message"]["sender_id"],str(two.id))
        self.assertNotIn("media_object_key",response.data[0]["last_message"])
        self.assertEqual(response.data[1]["last_message"]["text_body"],"Earlier")

    @patch("messaging.views.get_s3_client")
    def test_media_upload_and_url(self, s3):
        from django.core.files.uploadedfile import SimpleUploadedFile
        User = get_user_model()
        sender = User.objects.create_user(username="+15555550501")
        receiver = User.objects.create_user(username="+15555550502")
        stranger = User.objects.create_user(username="+15555550503")
        a = Profile.objects.create(user=sender, phone=sender.username)
        b = Profile.objects.create(user=receiver, phone=receiver.username)
        Profile.objects.create(user=stranger, phone=stranger.username)
        first, second = sorted((a, b), key=lambda x: x.id.int)
        Friendship.objects.create(user_a=first, user_b=second, requested_by=a, status="accepted")
        s3.return_value.generate_presigned_url.return_value = "https://test.invalid/media-signed"

        self.client.force_authenticate(user=sender)
        cid = self.client.post("/api/conversations/", {"phone": b.phone}, format="json").data["id"]
        photo = SimpleUploadedFile("pic.jpg", b"fake-jpeg", content_type="image/jpeg")
        res = self.client.post(
            "/api/conversations/" + cid + "/media/",
            {"file": photo, "type": "image", "text_body": "Look at this"},
            format="multipart",
        )
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.data["type"], "image")
        self.assertEqual(res.data["text_body"], "Look at this")
        self.assertEqual(res.data["media_url"], "https://test.invalid/media-signed")
        mid = res.data["id"]

        doc = SimpleUploadedFile("song.mp3", b"fake-mp3", content_type="audio/mpeg")
        res_doc = self.client.post(
            "/api/conversations/" + cid + "/media/",
            {"file": doc, "type": "document"},
            format="multipart",
        )
        self.assertEqual(res_doc.status_code, 201)
        self.assertEqual(res_doc.data["type"], "document")
        self.assertEqual(res_doc.data["text_body"], "song.mp3")

        self.client.force_authenticate(user=stranger)
        self.assertEqual(self.client.get("/api/conversations/" + cid + "/media/" + mid + "/").status_code, 404)

        self.client.force_authenticate(user=receiver)
        media_res = self.client.get("/api/conversations/" + cid + "/media/" + mid + "/")
        self.assertEqual(media_res.status_code, 200)
        self.assertEqual(media_res.data["url"], "https://test.invalid/media-signed")

    @patch("messaging.views.send_chat_message")
    @patch("messaging.views.get_s3_client")
    def test_text_and_media_push_notifications(self, s3, push):
        from django.core.files.uploadedfile import SimpleUploadedFile
        User = get_user_model()
        sender = User.objects.create_user(username="+15555550601")
        receiver = User.objects.create_user(username="+15555550602")
        a = Profile.objects.create(user=sender, phone=sender.username)
        b = Profile.objects.create(user=receiver, phone=receiver.username)
        first, second = sorted((a, b), key=lambda x: x.id.int)
        Friendship.objects.create(user_a=first, user_b=second, requested_by=a, status="accepted")
        AndroidDevice.objects.create(user=b, token="recv-token")

        self.client.force_authenticate(user=sender)
        cid = self.client.post("/api/conversations/", {"phone": b.phone}, format="json").data["id"]
        res = self.client.post("/api/conversations/" + cid + "/messages/", {"text": "Hey there"}, format="json")
        self.assertEqual(res.status_code, 201)
        push.assert_called()
        self.assertEqual(push.call_args.args[0], "recv-token")
        self.assertEqual(push.call_args.args[2], "Hey there")
        self.assertEqual(str(push.call_args.kwargs["conversation_id"]), cid)

        photo = SimpleUploadedFile("pic.jpg", b"fake", content_type="image/jpeg")
        res_img = self.client.post("/api/conversations/" + cid + "/media/", {"file": photo, "type": "image"}, format="multipart")
        self.assertEqual(res_img.status_code, 201)
        self.assertEqual(push.call_args.args[2], "Sent a photo")


class WebSocketTests(TransactionTestCase):
    def test_ws_auth_message_receipt_and_live_activity(self):
        from asgiref.sync import async_to_sync
        from channels.testing import WebsocketCommunicator
        from rest_framework.authtoken.models import Token
        from rest_framework.test import APIClient
        from config.asgi import application

        User = get_user_model()
        u1 = User.objects.create_user(username="+15555550701")
        u2 = User.objects.create_user(username="+15555550702")
        p1 = Profile.objects.create(user=u1, phone=u1.username, name="Alice")
        p2 = Profile.objects.create(user=u2, phone=u2.username, name="Bob")
        first, second = sorted((p1, p2), key=lambda x: x.id.int)
        Friendship.objects.create(user_a=first, user_b=second, requested_by=p1, status="accepted")
        from .models import Conversation
        c = Conversation.objects.create(user_a=first, user_b=second)
        t1 = Token.objects.create(user=u1)
        t2 = Token.objects.create(user=u2)

        async def _run():
            bad = WebsocketCommunicator(application, "/ws/events/?token=invalid")
            connected, _ = await bad.connect()
            self.assertFalse(connected)

            comm1 = WebsocketCommunicator(application, f"/ws/events/?token={t1.key}")
            comm2 = WebsocketCommunicator(application, f"/ws/events/?token={t2.key}")
            ok1, _ = await comm1.connect()
            ok2, _ = await comm2.connect()
            self.assertTrue(ok1)
            self.assertTrue(ok2)

            await comm1.send_json_to({"type": "typing.start", "conversation_id": str(c.id)})
            ev = await comm2.receive_json_from()
            self.assertEqual(ev["type"], "live.activity")
            self.assertEqual(ev["event"], "typing.start")
            self.assertEqual(ev["conversation_id"], str(c.id))

            await comm1.disconnect()
            await comm2.disconnect()

        async_to_sync(_run)()

        client = APIClient()
        client.force_authenticate(user=u1)

        async def _run_rest_events():
            comm1 = WebsocketCommunicator(application, f"/ws/events/?token={t1.key}")
            comm2 = WebsocketCommunicator(application, f"/ws/events/?token={t2.key}")
            await comm1.connect()
            await comm2.connect()

            from asgiref.sync import sync_to_async
            res = await sync_to_async(client.post)(f"/api/conversations/{c.id}/messages/", {"text": "WS hello"}, format="json")
            self.assertEqual(res.status_code, 201)
            mid = res.data["id"]

            msg_ev = await comm2.receive_json_from()
            self.assertEqual(msg_ev["type"], "message.created")
            self.assertEqual(msg_ev["message"]["id"], mid)
            self.assertEqual(msg_ev["message"]["text_body"], "WS hello")

            client2 = APIClient()
            client2.force_authenticate(user=u2)
            read_res = await sync_to_async(client2.post)(f"/api/conversations/{c.id}/messages/{mid}/read/")
            self.assertEqual(read_res.status_code, 200)

            rcpt_ev = await comm1.receive_json_from()
            self.assertEqual(rcpt_ev["type"], "receipt.updated")
            self.assertEqual(rcpt_ev["message_id"], mid)
            self.assertIsNotNone(rcpt_ev["read_at"])

            await comm1.disconnect()
            await comm2.disconnect()

        async_to_sync(_run_rest_events)()

    @patch("messaging.views.get_s3_client")
    def test_unread_count_pagination_reactions_and_presign(self, s3):
        from rest_framework.test import APIClient
        client = APIClient()
        User = get_user_model()
        u1 = User.objects.create_user(username="+15555550701")
        u2 = User.objects.create_user(username="+15555550702")
        p1 = Profile.objects.create(user=u1, phone=u1.username, name="One")
        p2 = Profile.objects.create(user=u2, phone=u2.username, name="Two")
        first, second = sorted((p1, p2), key=lambda x: x.id.int)
        Friendship.objects.create(user_a=first, user_b=second, requested_by=p1, status="accepted")

        client.force_authenticate(user=u1)
        cid = client.post("/api/conversations/", {"phone": p2.phone}, format="json").data["id"]
        m1 = client.post("/api/conversations/" + cid + "/messages/", {"text": "First"}, format="json").data
        m2 = client.post("/api/conversations/" + cid + "/messages/", {"text": "Second"}, format="json").data

        client.force_authenticate(user=u2)
        convos = client.get("/api/conversations/").data
        self.assertEqual(convos[0]["unread_count"], 2)

        # Pagination with before + limit
        page = client.get("/api/conversations/" + cid + "/messages/?limit=1").data
        self.assertEqual([m["id"] for m in page], [m2["id"]])
        older = client.get("/api/conversations/" + cid + "/messages/?limit=5&before=" + page[0]["sent_at"]).data
        self.assertEqual([m["id"] for m in older], [m1["id"]])

        # React & toggle off
        r1 = client.post("/api/conversations/" + cid + "/messages/" + m1["id"] + "/react/", {"emoji": "❤️"}, format="json")
        self.assertEqual(r1.status_code, 200)
        self.assertEqual(r1.data["reactions"], [{"emoji": "❤️", "count": 1, "me": True}])
        r2 = client.post("/api/conversations/" + cid + "/messages/" + m1["id"] + "/react/", {"emoji": "❤️"}, format="json")
        self.assertEqual(r2.data["reactions"], [])

        # Mark one read and check unread_count drops
        client.post("/api/conversations/" + cid + "/messages/" + m1["id"] + "/read/")
        self.assertEqual(client.get("/api/conversations/").data[0]["unread_count"], 1)

        # Direct S3 presign + finalize
        s3.return_value.generate_presigned_url.return_value = "https://test.invalid/put-signed"
        presign = client.post(
            "/api/conversations/" + cid + "/media/presign/",
            {"type": "video", "filename": "clip.mp4", "content_type": "video/mp4", "size_bytes": 1024},
            format="json",
        )
        self.assertEqual(presign.status_code, 200)
        self.assertEqual(presign.data["upload_url"], "https://test.invalid/put-signed")
        created = client.post(
            "/api/conversations/" + cid + "/media/",
            {"type": "video", "key": presign.data["key"], "duration_ms": 4000},
            format="json",
        )
        self.assertEqual(created.status_code, 201)
        self.assertEqual(created.data["type"], "video")

class TalkieTranscriptionStatusTests(TestCase):
    def test_no_speech_and_failed_are_distinguishable(self):
        from unittest.mock import patch
        import tempfile
        from django.contrib.auth import get_user_model
        from messaging.models import Conversation, Message, Profile
        from messaging.stt import _run_talkie_transcription

        u1 = get_user_model().objects.create_user(username="+15550001111")
        u2 = get_user_model().objects.create_user(username="+15550002222")
        p1 = Profile.objects.create(user=u1, phone="+15550001111")
        p2 = Profile.objects.create(user=u2, phone="+15550002222")
        conv = Conversation.objects.create(user_a=p1, user_b=p2)
        m_ns = Message.objects.create(conversation=conv, sender=p1, type="voice", media_object_key="k1", duration_ms=3000, transcript_status="pending")
        m_err = Message.objects.create(conversation=conv, sender=p1, type="voice", media_object_key="k2", duration_ms=3000, transcript_status="pending")

        with tempfile.NamedTemporaryFile(suffix=".m4a", delete=False) as f1:
            t1 = f1.name
        with tempfile.NamedTemporaryFile(suffix=".m4a", delete=False) as f2:
            t2 = f2.name

        with patch("messaging.stt.transcribe_audio_file", return_value={
            "transcript": "",
            "language": "en",
            "pipeline_ms": 550.0,
            "audio_duration_ms": 3000,
            "duration_before_vad_ms": 3000.0,
            "duration_after_vad_ms": 0.0,
            "rtf": 0.1833,
            "model": "base",
            "compute_type": "int8",
            "vad_mode": "explicit",
            "vad_enabled": True,
            "asr_invoked": False,
            "speech_segment_count": 0,
            "audio_decode_ms": 22.0,
            "vad_ms": 9.5,
            "audio_collect_ms": None,
            "asr_ms": None,
            "postprocess_ms": None,
            "original_audio_duration_ms": 3000.0,
            "retained_audio_duration_ms": 0.0,
            "pipeline_rtf": 0.0105,
            "asr_rtf": None,
            "is_no_speech": True,
        }):
            _run_talkie_transcription(str(m_ns.id), t1, 3000)

        m_ns.refresh_from_db()
        self.assertEqual(m_ns.transcript_status, "no_speech")
        self.assertEqual(m_ns.transcript, "")

        with patch("messaging.stt.transcribe_audio_file", side_effect=RuntimeError("boom")):
            _run_talkie_transcription(str(m_err.id), t2, 3000)

        m_err.refresh_from_db()
        self.assertEqual(m_err.transcript_status, "failed")

    def test_explicit_vad_early_exit_never_invokes_whisper(self):
        from unittest.mock import MagicMock, patch
        import numpy as np
        from messaging.stt import _transcribe_explicit_vad

        mock_loader = MagicMock()
        with (
            patch("faster_whisper.audio.decode_audio", return_value=np.zeros(32000, dtype=np.float32)),
            patch("faster_whisper.vad.get_speech_timestamps", return_value=[]),
        ):
            res = _transcribe_explicit_vad("dummy.m4a", model_loader=mock_loader, reuse_encoder=False)

        mock_loader.assert_not_called()
        self.assertFalse(res["asr_invoked"])
        self.assertTrue(res["is_no_speech"])
        self.assertEqual(res["speech_segment_count"], 0)
        self.assertIsNone(res["asr_ms"])
        self.assertIsNone(res["asr_rtf"])
        self.assertEqual(res["transcript"], "")

    def test_explicit_vad_speech_and_timestamp_restoration(self):
        from types import SimpleNamespace
        from unittest.mock import MagicMock, patch
        import numpy as np
        from messaging.stt import _transcribe_explicit_vad

        # 5s audio, speech chunk from 2.0s (32000) to 4.0s (64000)
        fake_audio = np.zeros(80000, dtype=np.float32)
        chunks = [{"start": 32000, "end": 64000}]
        fake_seg = SimpleNamespace(start=0.1, end=1.8, text=" Hello world", words=None)
        mock_model = MagicMock()
        mock_model.transcribe.return_value = (iter([fake_seg]), SimpleNamespace(language="en"))
        mock_loader = MagicMock(return_value=mock_model)

        with (
            patch("faster_whisper.audio.decode_audio", return_value=fake_audio),
            patch("faster_whisper.vad.get_speech_timestamps", return_value=chunks),
        ):
            res = _transcribe_explicit_vad("dummy.m4a", model_loader=mock_loader, reuse_encoder=False)

        mock_loader.assert_called_once()
        mock_model.transcribe.assert_called_once()
        _, kwargs = mock_model.transcribe.call_args
        self.assertEqual(kwargs.get("vad_filter"), False)
        self.assertTrue(res["asr_invoked"])
        self.assertFalse(res["is_no_speech"])
        self.assertEqual(res["speech_segment_count"], 1)
        self.assertEqual(res["transcript"], "Hello world")
        # 2.0s leading silence + 0.1s..1.8s -> 2.1s..3.8s
        self.assertEqual(res["segments"][0]["start"], 2.1)
        self.assertEqual(res["segments"][0]["end"], 3.8)

    def test_explicit_vad_respects_beam_size_and_segment_observability(self):
        from types import SimpleNamespace
        from unittest.mock import MagicMock, patch
        import numpy as np
        from django.test import override_settings
        from messaging.stt import _transcribe_explicit_vad

        fake_audio = np.zeros(48000, dtype=np.float32)
        chunks = [{"start": 16000, "end": 40000}]
        fake_seg = SimpleNamespace(
            start=0.0,
            end=1.2,
            text=" Test beam",
            words=None,
            tokens=[50364, 1440, 8884, 50424],
            avg_logprob=-0.3214,
            compression_ratio=1.125,
            no_speech_prob=0.042,
            temperature=0.0,
        )
        mock_model = MagicMock()
        mock_model.transcribe.return_value = (iter([fake_seg]), SimpleNamespace(language="en"))
        mock_loader = MagicMock(return_value=mock_model)

        with (
            override_settings(STT_BEAM_SIZE=3),
            patch("faster_whisper.audio.decode_audio", return_value=fake_audio),
            patch("faster_whisper.vad.get_speech_timestamps", return_value=chunks),
        ):
            res = _transcribe_explicit_vad("dummy.m4a", model_loader=mock_loader, reuse_encoder=False)

        _, kwargs = mock_model.transcribe.call_args
        self.assertEqual(kwargs.get("beam_size"), 3)
        self.assertEqual(res["beam_size"], 3)
        seg = res["segments"][0]
        self.assertEqual(seg["token_count"], 4)
        self.assertEqual(seg["avg_logprob"], -0.3214)
        self.assertEqual(seg["compression_ratio"], 1.125)
        self.assertEqual(seg["no_speech_prob"], 0.042)
        self.assertEqual(seg["temperature"], 0.0)

    def test_encoder_reuse_single_window_and_alignment(self):
        from types import SimpleNamespace
        from unittest.mock import MagicMock, patch
        import numpy as np
        from messaging.asr.encoder_reuse import transcribe_with_encoder_reuse

        # 301 frames -> content_frames = 300; window 0 must slice :300 (not :301)
        fake_features = np.arange(80 * 301, dtype=np.float32).reshape(80, 301)
        fake_eo = object()
        mock_model = MagicMock()
        mock_model.model.is_multilingual = True
        mock_model.model.detect_language.return_value = [[("<|en|>", 0.98), ("<|hi|>", 0.01)]]
        mock_model.feature_extractor.sampling_rate = 16000
        mock_model.feature_extractor.nb_max_frames = 3000
        mock_model.feature_extractor.return_value = fake_features
        mock_model.encode.return_value = fake_eo
        fake_seg = SimpleNamespace(
            start=0.0, end=1.5, text=" Hello", words=None,
            tokens=[1, 2], avg_logprob=-0.2, compression_ratio=1.0,
            no_speech_prob=0.01, temperature=0.0,
        )
        mock_model.generate_segments.return_value = iter([fake_seg])

        with (
            patch("messaging.asr.encoder_reuse.Tokenizer", return_value=MagicMock()),
            patch("messaging.asr.encoder_reuse.get_suppressed_tokens", return_value=[-1]),
        ):
            segs, info = transcribe_with_encoder_reuse(mock_model, np.zeros(48000, dtype=np.float32), beam_size=5)
            out = list(segs)

        self.assertEqual(len(out), 1)
        self.assertEqual(info.language, "en")
        self.assertAlmostEqual(info.language_probability, 0.98)
        mock_model.encode.assert_called_once()
        encoded_arg = mock_model.encode.call_args[0][0]
        self.assertEqual(encoded_arg.shape, (80, 3000))
        # Verify frame 300 was excluded before padding (frame 300 had values >= 80*300)
        self.assertTrue(np.all(encoded_arg[:, 300:] == 0.0))
        self.assertIs(mock_model.generate_segments.call_args[0][4], fake_eo)
        opts = mock_model.generate_segments.call_args[0][2]
        self.assertEqual(opts.beam_size, 5)
        self.assertEqual(opts.best_of, 5)
        self.assertEqual(opts.temperatures, [0.0, 0.2, 0.4, 0.6, 0.8, 1.0])
        self.assertTrue(opts.condition_on_previous_text)
        self.assertFalse(opts.without_timestamps)

    def test_encoder_reuse_30s_boundary_and_multi_window_reencoding(self):
        from types import SimpleNamespace
        from unittest.mock import MagicMock, patch
        import numpy as np
        from messaging.asr.encoder_reuse import transcribe_with_encoder_reuse

        # 3051 frames -> content_frames = 3050 (> 3000 nb_max_frames, ~30.5s)
        fake_features = np.ones((80, 3051), dtype=np.float32)
        eo_w0 = object()
        eo_w1 = object()
        mock_model = MagicMock()
        mock_model.model.is_multilingual = True
        mock_model.model.detect_language.return_value = [[("<|en|>", 0.99)]]
        mock_model.feature_extractor.sampling_rate = 16000
        mock_model.feature_extractor.nb_max_frames = 3000
        mock_model.feature_extractor.return_value = fake_features
        mock_model.encode.side_effect = [eo_w0, eo_w1]

        def fake_generate_segments(features, tokenizer, options, log_progress, encoder_output=None):
            # Window 0 reuses encoder_output; simulate window 1 (seek > 0) calling model.encode
            assert encoder_output is eo_w0
            yield SimpleNamespace(start=0.0, end=29.5, text=" Part one")
            _ = mock_model.encode(features[:, 3000:3050])
            yield SimpleNamespace(start=30.0, end=30.4, text=" Part two")

        mock_model.generate_segments.side_effect = fake_generate_segments

        with (
            patch("messaging.asr.encoder_reuse.Tokenizer", return_value=MagicMock()),
            patch("messaging.asr.encoder_reuse.get_suppressed_tokens", return_value=[-1]),
        ):
            segs, _ = transcribe_with_encoder_reuse(mock_model, np.zeros(16000 * 31, dtype=np.float32))
            out = list(segs)

        self.assertEqual(len(out), 2)
        self.assertEqual(mock_model.encode.call_count, 2)

    def test_encoder_reuse_fallbacks_for_short_explicit_unsupported_and_error(self):
        from types import SimpleNamespace
        from unittest.mock import MagicMock
        import numpy as np
        from messaging.asr.encoder_reuse import transcribe_with_encoder_reuse

        # 1. Explicit language="en" -> delegates to model.transcribe
        m1 = MagicMock()
        m1.model.is_multilingual = True
        m1.transcribe.return_value = (iter([]), MagicMock())
        transcribe_with_encoder_reuse(m1, np.zeros(16000, dtype=np.float32), language="en")
        m1.transcribe.assert_called_once()
        m1.encode.assert_not_called()

        # 2. Unsupported clip_timestamps / language_detection_segments -> delegates to model.transcribe
        m2 = MagicMock()
        m2.model.is_multilingual = True
        m2.transcribe.return_value = (iter([]), MagicMock())
        transcribe_with_encoder_reuse(m2, np.zeros(16000, dtype=np.float32), clip_timestamps=[0.0, 2.0])
        transcribe_with_encoder_reuse(m2, np.zeros(16000, dtype=np.float32), language_detection_segments=2)
        self.assertEqual(m2.transcribe.call_count, 2)
        m2.encode.assert_not_called()

        # 3. Very short audio (content_frames <= 0) -> delegates to model.transcribe
        m3 = MagicMock()
        m3.model.is_multilingual = True
        m3.feature_extractor.sampling_rate = 16000
        m3.feature_extractor.return_value = np.zeros((80, 1), dtype=np.float32)
        m3.transcribe.return_value = (iter([]), MagicMock())
        transcribe_with_encoder_reuse(m3, np.zeros(160, dtype=np.float32))
        m3.transcribe.assert_called_once()
        m3.encode.assert_not_called()

        # 4. Missing private API attribute -> safe fallback to model.transcribe with reason
        m4 = MagicMock(spec=["model", "feature_extractor", "encode", "hf_tokenizer", "transcribe"])
        m4.model.is_multilingual = True
        m4.model.detect_language = MagicMock()
        m4.transcribe.return_value = (iter([]), SimpleNamespace(language="en", language_probability=0.9))
        meta4 = {}
        transcribe_with_encoder_reuse(m4, np.zeros(16000, dtype=np.float32), meta_out=meta4)
        m4.transcribe.assert_called_once()
        self.assertFalse(meta4["encoder_reuse_applied"])
        self.assertEqual(meta4["encoder_reuse_fallback_reason"], "incompatible_private_api")

        # 5. Genuine implementation defect (RuntimeError) is NOT swallowed
        m5 = MagicMock()
        m5.model.is_multilingual = True
        m5.feature_extractor.sampling_rate = 16000
        m5.feature_extractor.nb_max_frames = 3000
        m5.feature_extractor.return_value = np.zeros((80, 100), dtype=np.float32)
        m5.encode.side_effect = RuntimeError("genuine bug")
        with self.assertRaises(RuntimeError):
            transcribe_with_encoder_reuse(m5, np.zeros(16000, dtype=np.float32))

    def test_encoder_reuse_timestamp_restoration_and_concurrent_isolation(self):
        from concurrent.futures import ThreadPoolExecutor
        from types import SimpleNamespace
        from unittest.mock import MagicMock, patch
        import numpy as np
        from messaging.asr.encoder_reuse import transcribe_with_encoder_reuse
        from messaging.stt import _transcribe_explicit_vad

        # Timestamp restoration with reuse_encoder=True
        fake_audio = np.zeros(80000, dtype=np.float32)
        chunks = [{"start": 32000, "end": 64000}]
        fake_seg = SimpleNamespace(
            start=0.2, end=1.6, text=" Reused", words=None,
            tokens=[1], avg_logprob=-0.1, compression_ratio=1.0,
            no_speech_prob=0.01, temperature=0.0,
        )
        mock_model = MagicMock()
        mock_model.model.is_multilingual = True
        mock_model.model.detect_language.return_value = [[("<|en|>", 0.99)]]
        mock_model.feature_extractor.sampling_rate = 16000
        mock_model.feature_extractor.nb_max_frames = 3000
        mock_model.feature_extractor.return_value = np.zeros((80, 201), dtype=np.float32)
        mock_model.encode.return_value = object()
        mock_model.generate_segments.return_value = iter([fake_seg])
        mock_loader = MagicMock(return_value=mock_model)

        with (
            patch("faster_whisper.audio.decode_audio", return_value=fake_audio),
            patch("faster_whisper.vad.get_speech_timestamps", return_value=chunks),
            patch("messaging.asr.encoder_reuse.Tokenizer", return_value=MagicMock()),
            patch("messaging.asr.encoder_reuse.get_suppressed_tokens", return_value=[-1]),
        ):
            res = _transcribe_explicit_vad("dummy.m4a", model_loader=mock_loader, reuse_encoder=True)

        self.assertTrue(res["reuse_encoder"])
        self.assertEqual(res["segments"][0]["start"], 2.2)
        self.assertEqual(res["segments"][0]["end"], 3.6)

        # Concurrent request isolation: each call receives its own encoder_output
        def run_isolated(tag):
            m = MagicMock()
            m.model.is_multilingual = True
            m.feature_extractor.sampling_rate = 16000
            m.feature_extractor.nb_max_frames = 3000
            m.feature_extractor.return_value = np.zeros((80, 100), dtype=np.float32)
            eo = SimpleNamespace(tag=tag)
            m.encode.return_value = eo
            m.model.detect_language.return_value = [[("<|en|>", 0.95)]]
            m.generate_segments.return_value = iter([SimpleNamespace(start=0.0, end=0.5, text=tag)])
            segs, _ = transcribe_with_encoder_reuse(m, np.zeros(16000, dtype=np.float32))
            got_eo = m.generate_segments.call_args[0][4]
            return got_eo.tag, list(segs)[0].text

        with (
            patch("messaging.asr.encoder_reuse.Tokenizer", return_value=MagicMock()),
            patch("messaging.asr.encoder_reuse.get_suppressed_tokens", return_value=[-1]),
            ThreadPoolExecutor(max_workers=2) as pool,
        ):
            r1, r2 = list(pool.map(run_isolated, ["req-a", "req-b"]))
        self.assertEqual(r1, ("req-a", "req-a"))
        self.assertEqual(r2, ("req-b", "req-b"))

    def test_encoder_reuse_low_language_probability_guard_and_benchmark_regression(self):
        from types import SimpleNamespace
        from unittest.mock import MagicMock, patch
        import numpy as np
        from pathlib import Path
        from messaging.asr.encoder_reuse import transcribe_with_encoder_reuse
        from eval_dataset import benchmark_stt

        # Low language probability (< 0.5) triggers fallback to model.transcribe
        m = MagicMock()
        m.model.is_multilingual = True
        m.feature_extractor.sampling_rate = 16000
        m.feature_extractor.nb_max_frames = 3000
        m.feature_extractor.return_value = np.zeros((80, 200), dtype=np.float32)
        m.encode.return_value = object()
        m.model.detect_language.return_value = [[("<|ne|>", 0.19), ("<|pa|>", 0.16)]]
        m.transcribe.return_value = (iter([]), SimpleNamespace(language="pa", language_probability=0.16))

        meta = {}
        transcribe_with_encoder_reuse(m, np.zeros(16000, dtype=np.float32), min_lang_prob=0.5, meta_out=meta)
        m.transcribe.assert_called_once()
        m.generate_segments.assert_not_called()
        self.assertTrue(meta["encoder_reuse_requested"])
        self.assertFalse(meta["encoder_reuse_applied"])
        self.assertEqual(meta["encoder_reuse_fallback_reason"], "low_language_probability")

        # Regression test: benchmark_stt.run_explicit(..., reuse_encoder=True) invokes transcribe_with_encoder_reuse
        fake_audio = np.zeros(32000, dtype=np.float32)
        with (
            patch.object(benchmark_stt, "decode_audio", return_value=fake_audio),
            patch.object(benchmark_stt, "get_speech_timestamps", return_value=[{"start": 0, "end": 16000}]),
            patch.object(benchmark_stt, "transcribe_with_encoder_reuse", return_value=(iter([]), SimpleNamespace(language="en", language_probability=0.99))) as mock_reuse,
        ):
            benchmark_stt.run_explicit(Path("dummy.m4a"), m, beam_size=5, reuse_encoder=True, min_lang_prob=0.5)
        mock_reuse.assert_called_once()

    def test_explicit_vad_passes_configured_temperatures(self):
        from types import SimpleNamespace
        from unittest.mock import MagicMock, patch
        import numpy as np
        from django.test import override_settings
        from messaging.stt import _transcribe_explicit_vad

        fake_audio = np.zeros(32000, dtype=np.float32)
        chunks = [{"start": 0, "end": 16000}]
        mock_model = MagicMock()
        mock_model.transcribe.return_value = (iter([]), SimpleNamespace(language="en", language_probability=0.99))
        mock_loader = MagicMock(return_value=mock_model)

        with (
            override_settings(STT_TEMPERATURES=[0.0], STT_REUSE_ENCODER=False),
            patch("faster_whisper.audio.decode_audio", return_value=fake_audio),
            patch("faster_whisper.vad.get_speech_timestamps", return_value=chunks),
        ):
            res = _transcribe_explicit_vad("dummy.m4a", model_loader=mock_loader)

        _, kwargs = mock_model.transcribe.call_args
        self.assertEqual(kwargs.get("temperature"), [0.0])
        self.assertEqual(res["temperatures"], [0.0])


@override_settings(ALLOWED_HOSTS=["testserver"])
class TranscriptSearchTests(TestCase):
    def setUp(self):
        User = get_user_model()
        self.sender = User.objects.create_user(username="+15555550151")
        self.recipient = User.objects.create_user(username="+15555550152")
        self.outsider = User.objects.create_user(username="+15555550153")
        self.sender_profile = Profile.objects.create(user=self.sender, phone=self.sender.username)
        self.recipient_profile = Profile.objects.create(user=self.recipient, phone=self.recipient.username)
        self.outsider_profile = Profile.objects.create(user=self.outsider, phone=self.outsider.username)
        self.conversation = self.make_conversation(self.sender_profile, self.recipient_profile)
        self.url = f"/api/conversations/{self.conversation.pk}/transcripts/search/"
        self.client = APIClient()
        self.client.force_authenticate(user=self.sender)

    def make_conversation(self, first, second):
        from .models import Conversation

        a, b = sorted((first, second), key=lambda profile: profile.id.int)
        Friendship.objects.create(user_a=a, user_b=b, requested_by=first, status="accepted")
        return Conversation.objects.create(user_a=a, user_b=b)

    def message(self, transcript, **overrides):
        from .models import Message

        return Message.objects.create(**{
            "conversation": self.conversation,
            "sender": self.sender_profile,
            "type": "voice",
            "transcript": transcript,
            "transcript_status": "completed",
            **overrides,
        })

    def test_search_finds_older_completed_talkies_in_this_chat_only(self):
        from .models import Message

        hit = self.message("Meet me at the market बाजार")
        self.message("market", transcript_status="pending")
        self.message("market", type="text")
        other = self.make_conversation(self.sender_profile, self.outsider_profile)
        self.message("market", conversation=other)
        Message.objects.bulk_create([
            Message(conversation=self.conversation, sender=self.sender_profile, type="text", text_body="market")
            for _ in range(55)
        ])
        for query in ("THE MARKET", "बाजार"):
            with self.subTest(query=query):
                response = self.client.get(self.url, {"q": query})
                self.assertEqual(response.status_code, 200)
                self.assertEqual([result["id"] for result in response.data["results"]], [str(hit.pk)])
                self.assertIsNone(response.data["next_before"])

        self.client.force_authenticate(user=self.recipient)
        self.assertEqual(self.client.get(self.url, {"q": "market"}).status_code, 200)
        self.client.force_authenticate(user=self.outsider)
        self.assertEqual(self.client.get(self.url, {"q": "market"}).status_code, 404)

    def test_cursor_keeps_matches_with_identical_timestamps(self):
        from .models import Message

        messages = [self.message("meet at noon") for _ in range(26)]
        Message.objects.filter(pk__in=[message.pk for message in messages]).update(sent_at=messages[0].sent_at)
        first = self.client.get(self.url, {"q": "noon"}).data
        second = self.client.get(self.url, {"q": "noon", "before": first["next_before"]}).data
        self.assertEqual(len(first["results"]), 25)
        self.assertEqual(len(second["results"]), 1)
        self.assertIsNone(second["next_before"])
        found_ids = [row["id"] for row in first["results"] + second["results"]]
        self.assertCountEqual(found_ids, [str(message.pk) for message in messages])
