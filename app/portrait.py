"""Render a single portrait in memory. Input is the image body, never a path or URL."""

from io import BytesIO

from flask import Response, request
from PIL import Image, ImageDraw, ImageOps
from werkzeug.exceptions import RequestEntityTooLarge

FORMATS = {"image/jpeg": "JPEG", "image/png": "PNG", "image/webp": "WEBP"}
MAX_BYTES = 5 * 1024 * 1024
SIZE = (768, 960)


def generate_portrait():
    fmt = FORMATS.get(request.mimetype)
    if not fmt:
        return {"error": {"message": "请选择 JPG、PNG 或 WebP 图片。"}}, 415
    # Keep the app-wide 16 KiB cap on other endpoints. No multipart temp files.
    request.max_content_length = MAX_BYTES
    try:
        raw = request.get_data(cache=False)
    except RequestEntityTooLarge:
        return {"error": {"message": "图片不能超过 5 MB。"}}, 413
    try:
        with Image.open(BytesIO(raw), formats=[fmt]) as image:
            if image.width * image.height > 16_000_000:
                return {"error": {"message": "图片不能超过 1600 万像素。"}}, 413
            if min(image.size) < 128 or getattr(image, "is_animated", False):
                return {"error": {"message": "请使用短边至少 128 像素的静态图片。"}}, 422
            frame = ImageOps.fit(ImageOps.exif_transpose(image).convert("RGBA"), SIZE,
                                 method=Image.Resampling.LANCZOS)
    except (Image.DecompressionBombError, Image.DecompressionBombWarning):
        return {"error": {"message": "图片分辨率过高。"}}, 413
    except (OSError, ValueError, SyntaxError, OverflowError):
        return {"error": {"message": "无法读取图片，请检查格式或换一张照片。"}}, 422

    # Rebuild from pixels to discard EXIF, comments and other identifying metadata.
    matte = Image.new("RGB", SIZE, "#e4e9dc")
    matte.paste(frame, mask=frame.getchannel("A"))
    mask = Image.new("L", SIZE, 0)
    draw = ImageDraw.Draw(mask)
    draw.rounded_rectangle((0, 0, 767, 959), radius=72, fill=255)
    draw.rectangle((0, 0, 767, 384), fill=0)
    draw.ellipse((0, 0, 767, 767), fill=255)
    result = Image.new("RGBA", SIZE)
    result.paste(matte, mask=mask)
    output = BytesIO()
    result.save(output, format="PNG", compress_level=3)
    return Response(output.getvalue(), mimetype="image/png",
                    headers={"X-Content-Type-Options": "nosniff"})
