import subprocess, tempfile, os, uuid

def handler(request, response):
    url = request.get("url", "")
    with tempfile.TemporaryDirectory() as tmp:
        out = f"/tmp/{uuid.uuid4()}.mp3"
        subprocess.run([
            "yt-dlp", "-x", "--audio-format", "mp3",
            "--audio-quality", "0", "-o", out, url
        ], check=True, capture_output=True)
        # return file
        data = open(out, "rb").read()
        response.setHeader("Content-Type", "audio/mpeg")
        response.setHeader("Content-Disposition", 'attachment; filename="audio.mp3"')
        response.send(data)
