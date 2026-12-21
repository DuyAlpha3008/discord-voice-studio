# Discord Personal Voice AI Bot + Web Studio (100% Local)

Hệ thống AI giọng nói cá nhân chạy hoàn toàn trên máy local (tối ưu cho **RTX 2080 Ti 11 GB VRAM**), kết nối vào Discord Voice Channel để nghe – hiểu – phản hồi bằng giọng clone của chính bạn, hỗ trợ **Wake-Word (`"này duy"`)**, lệnh **`/set-channel` đọc chat**, ngắt lời (*barge-in*) và **Web Studio Dashboard** điều khiển trực quan trên trình duyệt.

## Kiến trúc hệ thống

- **`ai_server/` (Python 3.12 + FastAPI, port `8000`)**:
  - **STT**: `faster-whisper` (`large-v3-turbo` với `int8_float16` trên CUDA/CTranslate2, hoặc `PhoWhisper-medium` của VinAI) nhận diện tiếng Việt kèm thuật ngữ IT chuẩn xác.
  - **TTS (Voice Cloning)**: `VieNeu-TTS` nhân bản giọng nói tức thì từ đoạn mẫu sạch 3–8 giây, chạy trên CPU GGUF/ONNX để không chiếm thêm CUDA context trên GPU.
- **`bot/` (Node.js + TypeScript, port `3001`)**:
  - Kết nối Discord qua `discord.js` + `@discordjs/voice` + `@snazzah/davey`.
  - Lọc Wake-Word (`"này duy"`, `"duy ơi"`), quản lý Follow-up Window, đọc tin nhắn từ kênh `/set-channel`, điều phối **Local Ollama** (`qwen3:8b` với `think=false` / `qwen2.5:7b`) hoặc **Google Gemini API** (`gemini-2.5-flash`), và phục vụ Web Studio + REST/WebSocket API.
- **`web/` (React + Vite + TypeScript)**:
  - Giao diện Web Studio tại `http://localhost:3001` để chọn kênh Voice/Text, chỉnh Wake-Words, sửa System Prompt, thu âm giọng mẫu trực tiếp từ mic trình duyệt, và theo dõi VRAM/Latency.

## Phân bổ VRAM thực tế (RTX 2080 Ti 11 GB, TTS chạy CPU)

FastAPI không sử dụng GPU. Mỗi tiến trình dùng GPU sẽ tự mở một **CUDA context** riêng (~0.3–0.8 GB): một cho `Ollama`, một cho `faster-whisper` (CTranslate2), và thêm một cái nếu bật TTS GPU (không khuyến nghị vì sẽ cộng dồn sát trần 11 GB khi tính cả Windows).

| Thành phần | Cấu hình khuyến nghị | VRAM ước tính |
| :--- | :--- | :--- |
| Windows + các app đang mở | Màn hình, trình duyệt, Discord | 0.5 – 1.5 GB |
| Ollama `qwen3:8b` | `Q4_K_M`, `num_ctx=4096`, `OLLAMA_NUM_PARALLEL=1`, `think=false` (gồm CUDA context) | ~6.0 – 6.5 GB |
| `faster-whisper` `large-v3-turbo` | `int8_float16` trên CTranslate2 (gồm CUDA context) | ~1.5 – 2.0 GB |
| `VieNeu-TTS` | Chạy trên CPU (GGUF/ONNX) | 0 GB |
| **Tổng thực tế** | **An toàn dưới ngưỡng 11 GB** | **~8.0 – 10.0 GB** |

> Lưu ý quan trọng:
> - Nên giữ `qwen3:8b` (`think=false`) thay vì đổi sang `qwen3.5:9b` (nặng hơn ~1.5 GB và mang phần xử lý ảnh không dùng tới).
> - Luôn khởi động Ollama qua `.\scripts\start_ollama_rtx2080ti.ps1` để ép `OLLAMA_NUM_PARALLEL=1`, `OLLAMA_FLASH_ATTENTION=1`, `OLLAMA_KV_CACHE_TYPE=q8_0` (tránh nhân KV cache lên nhiều slot gây OOM).
> - Sau khi bật đủ 3 thành phần, chạy `nvidia-smi`: nếu VRAM trống dưới **1 GB**, hãy chuyển Whisper về `medium` trước, đừng cắt `num_ctx`.

## Cài đặt từng bước (Windows PowerShell 5.1)

### 1. Kiểm tra công cụ hệ thống
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\check_gpu.ps1
```

Cài đặt các công cụ còn thiếu (nếu chưa có):
- **Ollama**: `winget install Ollama.Ollama` rồi tải model:
  ```powershell
  ollama pull qwen3:8b
  ```
  *(Tùy chọn thêm: `ollama pull qwen2.5:7b` hoặc `ollama pull gemma3:12b`)*
- **eSpeak NG** (bắt buộc cho `VieNeu-TTS` xử lý âm vị):
  ```powershell
  winget install eSpeak-NG.eSpeak-NG
  ```

### 2. Tạo Discord Bot & lấy Token
1. Truy cập [Discord Developer Portal](https://discord.com/developers/applications) → **New Application** → mục **Bot**.
2. Bật các **Privileged Gateway Intents**:
   - **MESSAGE CONTENT INTENT** *(bắt buộc cho lệnh `/set-channel` đọc chat)*.
   - Bật thêm **SERVER MEMBERS INTENT** nếu muốn hiển thị tên thành viên đầy đủ khi đọc `@mention`.
3. Copy **Bot Token** và **Application ID (Client ID)**.
4. Mục **OAuth2 → URL Generator**: chọn scopes `bot` và `applications.commands`; chọn permissions `Connect`, `Speak`, `Use Voice Activity`, `View Channels`, `Read Message History`, `Send Messages` rồi mời bot vào server.
5. Tạo file `.env` từ `.env.example` và điền `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_GUILD_ID` (tùy chọn để đăng ký slash command tức thì trong server test). Nếu muốn dùng **Google Gemini API** thay cho Ollama, điền thêm `GEMINI_API_KEY` vào `.env` hoặc nhập trực tiếp trên Web Studio (tab **Models & VRAM**).

### 3. Cài đặt AI Voice Server (`ai_server/`)
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\setup_local_ai.ps1
```

### 4. Cài đặt Bot & Build Web Studio
```powershell
cd "h:\Discord Voice\web"; npm install; npm run build
cd "h:\Discord Voice\bot"; npm install; npm run build
```

## Thu âm giọng mẫu chuẩn
1. Ghi âm 30–60 giây trong phòng yên tĩnh (tắt quạt, mic cách miệng 15–20 cm), nói tự nhiên bằng tiếng Việt xen vài từ IT quen thuộc (`Docker`, `server`, `bug`, `Discord`).
2. Chuẩn hóa nhanh bằng script:
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\prep_voice_sample.ps1 -InputPath "C:\path\to\raw.wav" -StartSec 5 -DurationSec 7
   ```
3. Hoặc vào **Web Studio → Voice Studio** để thu âm trực tiếp bằng micro trên trình duyệt và nhấn **Test Voice**.

## Khởi chạy hệ thống

### Cách nhanh nhất (1-click trên Windows)
Nháy đúp file **`start_studio.bat`** ở thư mục gốc (`h:\Discord Voice\start_studio.bat`) để tự động bật AI Voice Server (`8000`), Discord Bot + Web Studio (`3001`) và mở trình duyệt tại `http://127.0.0.1:3001`.

### Chạy thủ công từng cửa sổ PowerShell
Mở 3 cửa sổ PowerShell (nếu dùng **Google Gemini API** làm não AI thì không cần bật cửa sổ Ollama):

**Cửa sổ 1 — Ollama Server (khóa 1 slot + KV cache q8_0):**
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "h:\Discord Voice\scripts\start_ollama_rtx2080ti.ps1"
```

**Cửa sổ 2 — AI Voice Server (port 8000):**
```powershell
cd "h:\Discord Voice\ai_server"; .\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

**Cửa sổ 3 — Discord Bot + Web Studio (port 3001):**
```powershell
cd "h:\Discord Voice\bot"; npm start
```

Mở trình duyệt tại: `http://localhost:3001`

## Nâng cấp độ giống giọng 90–95% với RVC v2 (Applio)

Nếu muốn giọng đọc đạt độ giống **90–95%** âm sắc thật của bạn (kết hợp **VieNeu-TTS → RVC v2** trên RTX 2080 Ti):
1. Thu 5–10 phút giọng nói sạch của bạn rồi cắt clip chuẩn 48kHz:
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\prep_rvc_dataset.ps1 -InputDir "C:\thu_am"
   ```
2. Cài đặt Applio RVC v2 vào `tools\Applio`:
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\install_applio_rvc.ps1
   ```
3. Mở `tools\Applio\run-applio.bat` để train 1 lần (`F0: rmvpe`, `250–300 epochs`), sau đó vào **Web Studio → Voice Studio → mục RVC v2 Voice Conversion** để tải file `.pth` + `.index` lên và bật **VieNeu-TTS → RVC**. Khi chạy lại `start_studio.bat`, RVC Worker (cổng `8001`) sẽ tự khởi động kèm.

## Lệnh Slash Commands trên Discord
- `/join` — Vào Voice Channel bạn đang đứng.
- `/leave` — Rời Voice Channel.
- `/set-channel [channel] [mode]` — Chọn kênh text để bot đọc chat vào Voice Channel (`read_aloud`, `ask_on_wake`, `both`).
- `/unset-channel` — Tắt đọc kênh chat.
- `/persona [prompt]` — Đổi nhanh tính cách / system prompt của bot.
- `/voice-test <text>` — Test phát câu nói bằng giọng clone vào Voice Channel.
- `/mute` — Bật/tắt tạm dừng nghe Voice Channel.
