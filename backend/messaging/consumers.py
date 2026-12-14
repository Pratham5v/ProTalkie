from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer
from django.db.models import Q

from .models import Conversation

ALLOWED_LIVE_EVENTS = ("typing.start", "typing.stop", "recording.start", "recording.stop")


@database_sync_to_async
def _other_participant_id(conversation_id, profile_id):
    convo = (
        Conversation.objects.filter(id=conversation_id)
        .filter(Q(user_a_id=profile_id) | Q(user_b_id=profile_id))
        .values("user_a_id", "user_b_id")
        .first()
    )
    if not convo:
        return None
    return convo["user_b_id"] if convo["user_a_id"] == profile_id else convo["user_a_id"]


class EventsConsumer(AsyncJsonWebsocketConsumer):
    group_name = None

    async def connect(self):
        profile = self.scope.get("profile")
        if not profile:
            await self.close(code=4401)
            return
        self.profile = profile
        self.group_name = f"user_{profile.id}"
        await self.channel_layer.group_add(self.group_name, self.channel_name)
        await self.accept()

    async def disconnect(self, close_code):
        if self.group_name:
            await self.channel_layer.group_discard(self.group_name, self.channel_name)

    async def receive_json(self, content, **kwargs):
        if not isinstance(content, dict):
            return
        event_type = content.get("type")
        conversation_id = content.get("conversation_id")
        if event_type not in ALLOWED_LIVE_EVENTS or not conversation_id:
            return
        try:
            other_id = await _other_participant_id(conversation_id, self.profile.id)
        except Exception:
            return
        if not other_id:
            return
        await self.channel_layer.group_send(
            f"user_{other_id}",
            {
                "type": "user.event",
                "payload": {
                    "type": "live.activity",
                    "event": event_type,
                    "conversation_id": str(conversation_id),
                    "sender_id": str(self.profile.id),
                },
            },
        )

    async def user_event(self, event):
        await self.send_json(event["payload"])
