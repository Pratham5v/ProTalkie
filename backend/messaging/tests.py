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

