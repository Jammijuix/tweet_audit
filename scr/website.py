"""Serves the built website quickly: text files are squeezed, and browsers keep what cannot change."""
from pathlib import Path

from starlette.middleware.gzip import GZipMiddleware
from starlette.responses import Response
from starlette.staticfiles import StaticFiles

ALREADY_SMALL = (".webp", ".jpg", ".mp4", ".woff2", ".png", ".ico")
# Next.js puts a new name on these files whenever they change, so an old copy is never wrong.
NAMED_BY_CONTENT = "_next/static/"


class _Files(StaticFiles):
    def lookup_path(self, path: str):
        """The page /how-it-works is the file how-it-works.html."""
        if "." not in path:
            page = super().lookup_path(path + ".html")
            if page[1]:
                return page
        return super().lookup_path(path)

    async def get_response(self, path: str, scope) -> Response:
        response = await super().get_response(path, scope)
        keep = path.startswith(NAMED_BY_CONTENT) and response.status_code in (200, 304)
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable" if keep else "no-cache"
        return response


class Website:
    """Only for files. Squeezing a running scan would hold its results back."""

    def __init__(self, folder: Path):
        self.files = _Files(directory=folder, html=True)
        self.squeezed = GZipMiddleware(self.files, minimum_size=1000, compresslevel=6)

    async def __call__(self, scope, receive, send):
        app = self.files if scope["path"].endswith(ALREADY_SMALL) else self.squeezed
        await app(scope, receive, send)
