"""Sends visitors to the one right address: always https, and without "www"."""
from urllib.parse import urlsplit

from starlette.datastructures import Headers
from starlette.responses import RedirectResponse

from scr.config import settings


class OneAddress:
    """Logins and saved results belong to one exact address, so two would look like lost work."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http" and settings.is_production:
            headers = Headers(scope=scope)
            host = headers.get("host", "")
            home = urlsplit(settings.site_url).netloc
            is_www = host == f"www.{home}"
            # Hosts take care of https themselves and say here what the visitor used.
            if is_www or headers.get("x-forwarded-proto") == "http":
                query = scope["query_string"].decode("latin-1")
                path = scope.get("raw_path", b"/").decode("latin-1").split("?")[0]
                url = f"https://{home if is_www else host}{path}{f'?{query}' if query else ''}"
                await RedirectResponse(url, status_code=308)(scope, receive, send)
                return
        await self.app(scope, receive, send)
