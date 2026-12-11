%%writefile worker.py
import os
import time
import subprocess
import requests
import asyncio
import edge_tts
import torch
from diffusers import WanPipeline
from diffusers.utils import export_to_video

SERVER_URL = "https://yt-vedioai.vercel.app"
WORKER_ID = "colab_t4_worker_1"
MODEL_ID = "Wan-AI/Wan2.1-T2V-1.3B-Diffusers"

os.makedirs("work_dir", exist_ok=True)
pipe = None


def load_wan_model():
    global pipe
    if pipe is not None:
        return pipe
    print("Wan 2.1 মডেল লোড হচ্ছে...")
    dtype = torch.float16 if torch.cuda.is_available() else torch.float32
    pipe = WanPipeline.from_pretrained(MODEL_ID, torch_dtype=dtype)
    if torch.cuda.is_available():
        pipe.to("cuda")
    print("Wan 2.1 মডেল রেডি!")
    return pipe


async def generate_voice(text, out_path, voice="bn-BD-NabanitaNeural"):
    if not text or not text.strip():
        return False
    communicate = edge_tts.Communicate(text.strip(), voice)
    await communicate.save(out_path)
    return os.path.exists(out_path) and os.path.getsize(out_path) > 0


def generate_clip(prompt, out_mp4, num_frames=41, fps=8):
    model = load_wan_model()
    result = model(
        prompt=prompt,
        num_frames=num_frames,
        guidance_scale=5.0
    )
    frames = result.frames[0]
    export_to_video(frames, out_mp4, fps=fps)
    return os.path.exists(out_mp4)


def add_audio_to_clip(video_path, audio_path, out_path):
    cmd = [
        "ffmpeg", "-y",
        "-i", video_path,
        "-i", audio_path,
        "-c:v", "copy",
        "-c:a", "aac",
        "-shortest",
        out_path
    ]
    subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)


def process_task(task):
    job_id = task["job_id"]
    scene_num = task["scene_number"]
    prompt = task.get("visual_prompt") or task.get("title") or "cinematic scene"
    voice_text = task.get("voice_text") or ""

    job_dir = os.path.join("work_dir", job_id)
    os.makedirs(job_dir, exist_ok=True)

    raw_clip = os.path.join(job_dir, f"raw_{scene_num}.mp4")
    final_clip = os.path.join(job_dir, f"scene_{scene_num}.mp4")
    voice_mp3 = os.path.join(job_dir, f"voice_{scene_num}.mp3")

    print(f"[{job_id}] Scene {scene_num} তৈরি হচ্ছে...")
    generate_clip(prompt, raw_clip)

    upload_target = raw_clip
    if voice_text.strip():
        has_voice = asyncio.run(generate_voice(voice_text, voice_mp3))
        if has_voice:
            add_audio_to_clip(raw_clip, voice_mp3, final_clip)
            upload_target = final_clip

    with open(upload_target, "rb") as f:
        r = requests.post(
            f"{SERVER_URL}/api/upload-clip",
            data={"job_id": job_id, "scene_number": scene_num, "worker_id": WORKER_ID},
            files={"video": (f"scene_{scene_num}.mp4", f, "video/mp4")},
            timeout=120
        )
    print(f"[{job_id}] Scene {scene_num} আপলোড স্ট্যাটাস:", r.status_code, r.text)


def main():
    print(f"Star Video AI GPU Worker ({WORKER_ID}) চালু হয়েছে...")
    while True:
        try:
            res = requests.get(
                f"{SERVER_URL}/api/get-task",
                params={"worker_id": WORKER_ID},
                timeout=20
            )
            if res.status_code == 200:
                try:
                    data = res.json()
                except ValueError:
                    print("JSON নয়, রেসপন্স:", res.text[:120])
                    time.sleep(5)
                    continue

                if data.get("has_task"):
                    process_task(data)
                else:
                    time.sleep(5)
            else:
                print("সার্ভার স্ট্যাটাস:", res.status_code, res.text[:100])
                time.sleep(5)
        except Exception as e:
            print("এরর:", e)
            time.sleep(5)


if __name__ == "__main__":
    main()
