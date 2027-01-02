# Naira Studio

Launch Start Studio.bat. The embedded browser retains its own sign-ins. Nothing in Studio schedules publication or analytics.

## First session

1. Use Settings to save one full front image and a separate side-view collage of the same character. Choose JPG, PNG or WebP.
2. Choose an outfit directory or fill G:\AI\AI Influencer\Outfits. Each image is one look. Nested folders are supported. Keep filenames stable. Renames, moves and duplicate copies count as new looks.
3. Select an image engine. Start local ComfyUI for FLUX or add a Gemini API key for Gemini Image and Veo. Browser sign-ins are separate from API access. API calls may incur charges. Studio stores keys in local config.json.
4. Describe a scene. Optionally attach one product photo and pick a room. Click the sparkle button. The front, collage, clothing and optional references go to the selected service.
5. Preview with the dice or search the folder picker. Unselected means random. An outfit is marked only once a valid generated image is saved in G:\AI\AI Influencer\Drafts. Failed calls and previews do not count. After exhaustion the next selection starts a fresh cycle. Web generations and videos do not change ticks.

## Local model installation

The installer uses Python 3.11 with requests. It downloads the FLUX.2 Klein 4B distilled FP8 model and Flux2 VAE into F:/AI/ComfyUI_windows_portable/ComfyUI/models. When the local naira_qwen3_vl_4b_instruct_text.safetensors exists, the installer skips the standard Qwen download. This local alternative contains only the language weights of Qwen3-VL-4B-Instruct. It passed two ComfyUI text encoding tests. It may give different results from the standard encoder. Studio prefers the standard encoder if both exist.

The downloaded files are checked against upstream SHA-256 before renaming. To resume interrupted transfers run python install_klein.py from this directory after the earlier installer exits.

Click ComfyUI or Settings → Start / test ComfyUI. Studio reuses a running server or launches F:\AI\ComfyUI_windows_portable\run_nvidia_gpu_fast_fp16_accumulation.bat on port 8188. Local image and video jobs use the same startup check. Save any changed localhost URL first.

## Video and publishing

Use a completed image as the first attachment with Veo, or use Google Flow to copy a prompt and open the web app. Add the files manually inside Flow. The optional custom ComfyUI video mode needs a separate compatible API workflow with local file inputs and a video output.

Type the caption and click Prepare post + Story. Select a completed image or video. FFmpeg saves a 1080 × 1350 feed version, a 1080 × 1920 Story and caption.txt to a new folder under G:\AI\AI Influencer\Ready. Review the files and share manually through the platform shortcuts where supported. The older chat inbox buttons copy files to a separate legacy automation directory. No scheduler is started by Studio.

Run node production.test.js for the wardrobe tests. Use --live with an isolated ComfyUI instance on port 8197 to validate workflow node schemas.
