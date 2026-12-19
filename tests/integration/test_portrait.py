from io import BytesIO

import pytest
from PIL import Image, PngImagePlugin

from app import create_app
from app.media import Media
from app.portrait import MAX_BYTES
from conversation import service

ENDPOINT = "/api/avatars/generate"
ORIGIN = {"Origin": "http://localhost"}


@pytest.fixture
def client(tmp_path):
    app = create_app({"TESTING": True, "SECRET_KEY": "test-only",
                      "MEMORY_DB": tmp_path / "portrait.sqlite",
                      "DIALOGUE_PROVIDER": False, "MEDIA": Media()})
    yield app.test_client()
    app.extensions["psyche_memory"].close()
    service.configure()


def picture(size=(288, 360), fmt="PNG"):
    buf = BytesIO()
    meta = PngImagePlugin.PngInfo()
    meta.add_text("comment", "private description")
    Image.new("RGB", size, "#4c603e").save(buf, format=fmt, pnginfo=meta)
    return buf.getvalue()


def test_origin_and_identity_required(client):
    assert client.post(ENDPOINT, headers=ORIGIN).status_code == 401
    client.get("/")
    for headers in ({}, {"Origin": "https://another.example"}):
        assert client.post(ENDPOINT, headers=headers).status_code == 403


@pytest.mark.parametrize(("fmt", "mime"), [("PNG", "image/png"), ("JPEG", "image/jpeg"), ("WEBP", "image/webp")])
def test_portrait_is_transparent_and_strips_metadata(client, fmt, mime):
    client.get("/")
    response = client.post(ENDPOINT, headers=ORIGIN, data=picture(fmt=fmt), content_type=mime)
    assert response.status_code == 200 and response.mimetype == "image/png"
    assert response.cache_control.no_store
    with Image.open(BytesIO(response.data)) as image:
        assert image.size == (768, 960)
        assert image.mode == "RGBA"
        assert image.getpixel((0, 0)) == (0, 0, 0, 0)
        assert image.getpixel((384, 480))[3] == 255
        assert not image.getexif() and "comment" not in image.info
    assert client.get("/api/memories").json == {"items": []}


def test_upload_limits_are_local_to_portraits(client):
    client.get("/")
    for payload, code in [
        (b"bad", 422), (picture((80, 80)), 422), (picture(fmt="JPEG"), 422),
        (b"x" * (MAX_BYTES + 1), 413),
    ]:
        result = client.post(ENDPOINT, headers=ORIGIN, data=payload, content_type="image/png")
        assert result.status_code == code and result.json["error"]["message"]
    assert client.post(ENDPOINT, headers=ORIGIN, data=b"<svg/>",
                       content_type="image/svg+xml").status_code == 415
    assert client.application.config["MAX_CONTENT_LENGTH"] == 16_384
    assert client.patch("/api/memories/test", headers=ORIGIN, data=b"x" * 17000,
                        content_type="application/json").status_code == 413
