import os
from urllib.parse import parse_qs

from channels.db import database_sync_to_async
from channels.routing import ProtocolTypeRouter, URLRouter
from django.core.asgi import get_asgi_application
from django.urls import path

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
django_asgi_app = get_asgi_application()

from rest_framework.authtoken.models import Token  # noqa: E402
from messaging.consumers import EventsConsumer  # noqa: E402


@database_sync_to_async
def _profile_for_token(key):
    if not key:
        return None
    token = Token.objects.select_related("user__profile").filter(key=key).first()
    if not token or not token.user.is_active:
        return None
    return getattr(token.user, "profile", None)


class TokenAuthMiddleware:
    def __init__(self, inner):
        self.inner = inner

    async def __call__(self, scope, receive, send):
        qs = parse_qs((scope.get("query_string") or b"").decode("utf-8"))
        token_key = (qs.get("token") or [""])[0].strip()
        if not token_key:
            for name, val in scope.get("headers") or []:
                if name == b"authorization":
                    raw = val.decode("utf-8", errors="ignore")
                    if raw.lower().startswith("token "):
                        token_key = raw[6:].strip()
                    break
        scope["profile"] = await _profile_for_token(token_key)
        return await self.inner(scope, receive, send)


application = ProtocolTypeRouter({
    "http": django_asgi_app,
    "websocket": TokenAuthMiddleware(
        URLRouter([
            path("ws/events/", EventsConsumer.as_asgi()),
        ])
    ),
})
