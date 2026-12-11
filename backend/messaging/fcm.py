import firebase_admin
from firebase_admin import messaging

def send_test_notification(device_token):
    try:
        app = firebase_admin.get_app()
    except ValueError:
        app = firebase_admin.initialize_app()
    message = messaging.Message(
        token=device_token,
        notification=messaging.Notification(title="Walkie Talkie", body="Your test notification arrived."),
        android=messaging.AndroidConfig(
            priority="high",
            notification=messaging.AndroidNotification(channel_id="messages"),
        ),
        data={"type":"test"},
    )
    return messaging.send(message, app=app)


def send_friend_request(device_token, sender_phone):
    try:
        app = firebase_admin.get_app()
    except ValueError:
        app = firebase_admin.initialize_app()
    message = messaging.Message(
        token=device_token,
        notification=messaging.Notification(title="New friend request", body=sender_phone + " sent you a friend request."),
        android=messaging.AndroidConfig(priority="high", notification=messaging.AndroidNotification(channel_id="messages")),
        data={"type":"friend_request"},
    )
    return messaging.send(message, app=app)


def send_talkie(device_token, message_id, conversation_id=None, url=None, duration_ms=None):
    try:
        app = firebase_admin.get_app()
    except ValueError:
        app = firebase_admin.initialize_app()
    data = {"type": "talkie", "message_id": str(message_id)}
    if conversation_id is not None:
        data["conversation_id"] = str(conversation_id)
    if url:
        data["url"] = str(url)
    if duration_ms is not None:
        data["duration_ms"] = str(duration_ms)
    message = messaging.Message(
        token=device_token,
        android=messaging.AndroidConfig(priority="high"),
        data=data,
    )
    return messaging.send(message, app=app)


def send_chat_message(device_token, sender_label, preview, conversation_id, message_id, message_type="text"):
    try:
        app = firebase_admin.get_app()
    except ValueError:
        app = firebase_admin.initialize_app()
    message = messaging.Message(
        token=device_token,
        notification=messaging.Notification(title=sender_label, body=preview),
        android=messaging.AndroidConfig(
            priority="high",
            notification=messaging.AndroidNotification(channel_id="messages"),
        ),
        data={
            "type": "message",
            "conversation_id": str(conversation_id),
            "message_id": str(message_id),
            "kind": str(message_type),
        },
    )
    return messaging.send(message, app=app)

