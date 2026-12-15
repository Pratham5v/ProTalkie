from django.contrib import admin
from django.http import JsonResponse
from django.urls import path
from messaging import views

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/health/", lambda request: JsonResponse({"status":"ok"})),
    path("api/auth/demo-login/", views.demo_login),
    path("api/auth/send-otp/", views.send_otp),
    path("api/auth/verify-otp/", views.check_otp),
    path("api/profile/", views.profile),
    path("api/notifications/android-device/", views.android_device),
    path("api/notifications/test/", views.test_notification),
    path("api/contacts/match/", views.match_contacts),
    path("api/friend-requests/", views.friend_requests),
    path("api/friend-requests/<uuid:friendship_id>/respond/", views.respond_friend_request),
    path("api/talkies/pending/", views.pending_talkies),
    path("api/conversations/<uuid:conversation_id>/talkies/", views.send_talkie_message),
    path("api/conversations/<uuid:conversation_id>/talkies/<uuid:message_id>/playback/", views.talkie_playback),
    path("api/conversations/<uuid:conversation_id>/talkies/<uuid:message_id>/played/", views.mark_talkie_played),
    path("api/conversations/", views.conversations),
    path("api/conversations/<uuid:conversation_id>/messages/", views.messages),
    path("api/conversations/<uuid:conversation_id>/transcripts/search/", views.search_transcripts),
    path("api/conversations/<uuid:conversation_id>/ping/", views.send_ping),
    path("api/conversations/<uuid:conversation_id>/messages/<uuid:message_id>/read/", views.mark_read),
    path("api/conversations/<uuid:conversation_id>/messages/<uuid:message_id>/react/", views.react_to_message),
    path("api/conversations/<uuid:conversation_id>/media/presign/", views.presign_media_upload),
    path("api/conversations/<uuid:conversation_id>/media/", views.send_media_message),
    path("api/conversations/<uuid:conversation_id>/media/<uuid:message_id>/", views.media_url),
]
