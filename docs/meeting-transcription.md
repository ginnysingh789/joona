# Meeting Recording & Batch Transcription Architecture

This document outlines the design and implementation of Joona's manual **Meeting Transcript** feature, built to record meetings in the background (microphone + Windows system audio) and produce a single speaker-labeled `.txt` transcript when stopped.

## Design Goals

1. **Zero meeting alerts & full privacy:** Audio is captured locally via Windows WASAPI loopback and transcribed locally in `joona-engine`.
2. **Maximum accuracy & speed:** Post-meeting batch transcription gives the local model full utterance context and uses Silero VAD silence trimming, without real-time UI or chunking overhead.
3. **Speaker separation in one file:** Microphone (`You`) and system loopback (`Others`) are recorded on separate, timeline-aligned 16 kHz mono tracks and merged chronologically by segment timestamp.
4. **No auto-paste:** Meeting transcripts bypass `Inserter` and save directly to a `.txt` file in `Documents\Joona Meetings\` (or `$JOONA_HOME/meetings`), while also logging to SQLite history.

---

## Execution Flow

```mermaid
flowchart TD
    A["User clicks 'Start Meeting' (Hub or Bar menu)"] --> B["IPC: meeting_start -> Command::StartMeeting"]
    B --> C["Capture::start_meeting()"]
    C --> D["Mic stream (cpal input)"]
    C --> E["System audio (cpal WASAPI loopback)"]
    D --> F["pump_meeting(): resample to 16 kHz mono & align timeline"]
    E --> F
    F --> G["Tap.recording (You) + Tap.loopback (Others)"]
    G --> H["User clicks 'Stop & Transcribe' -> Command::StopMeeting"]
    H --> I["joona-engine transcribes Mic track -> TranscribeResult"]
    I --> J["joona-engine transcribes Loopback track (if non-silent)"]
    J --> K["merge_meeting_transcript(): clean via Dictionary/Basic polish & sort by start_ms"]
    K --> L["Write meeting-YYYY-MM-DD_HH-MM-SS.txt + log History (Delivery::Saved)"]
    L --> M["Emit MeetingTranscriptReady + Toast"]
```

---

## Key Changes by Module

### 1. Audio Capture (`apps/desktop/src-tauri/src/audio/`)
- **`recording.rs`**: Added `Recording::new_unlimited()` so meeting sessions bypass the 20-minute dictation cap (`MAX_SAMPLES`).
- **`capture.rs`**:
  - Added `AudioSink::on_loopback(&mut self, samples: &[f32])` (default no-op for normal dictations).
  - Added `Capture::start_meeting()`, which opens the user's microphone stream and, on Windows, opens `host.default_output_device()` via `open_loopback()` (`cpal` WASAPI loopback). If no output device is available, it logs a warning and falls back to mic-only.
  - Added `pump_meeting()`, which resamples both streams to 16 kHz mono and aligns loopback chunks to the microphone's sample timeline (padding silence when no system audio is playing) so segment timestamps match wall-clock time.

### 2. Local Engine Limit (`crates/joona-engine/src/main.rs`)
- Raised `MAX_SESSION_SAMPLES` from 25 minutes to 4 hours (`4 * 60 * 60 * SAMPLE_RATE`) to support full-length meetings.

### 3. Routing, Storage & History (`apps/desktop/src-tauri/src/`)
- **`hotkeys/gesture.rs`**: Added `Mode::Meeting`.
- **`router/mod.rs`**: `Mode::Meeting` sets `output: None` (transcribes in the spoken language) and bar label `"Meeting"`.
- **`paths.rs`**: Added `paths::meetings_dir()` (`%USERPROFILE%\Documents\Joona Meetings` on Windows, `~/Documents/Joona Meetings` on macOS/Linux, or `$JOONA_HOME/meetings`).
- **`history.rs`**: Added `Delivery::Saved` and `"meeting"` mode serialization.

### 4. Session Controller (`apps/desktop/src-tauri/src/session/`)
- **`session/ui.rs`**: Added `MeetingTranscript` payload and `Ui::meeting_saved()`.
- **`session/mod.rs`**:
  - Added `Command::StartMeeting`, `Command::StopMeeting`, `Command::MeetingLoopbackTranscribed`, and `Command::MeetingSaved`.
  - `Tap::new_meeting()` initializes unlimited `recording` and `loopback` buffers.
  - `finalize()` allows meetings to proceed even if the microphone is muted, provided system loopback audio is present.
  - `transcribed()` saves the mic `TranscribeResult` and triggers `transcribe_meeting_loopback()` if the loopback track has speech.
  - `merge_meeting_transcript()` cleans each segment through `pipeline::process()` (applying the user's custom **Dictionary** and basic punctuation cleanup with `press_enter: false`), labels segments `[MM:SS] You:` / `[MM:SS] Others:`, and sorts them chronologically.
  - `meeting_saved()` writes the `.txt` file, logs to `History` with `Delivery::Saved`, emits `MeetingTranscriptReady`, and shows a toast—completely bypassing `Inserter`.

### 5. IPC & Frontend Controls (`ipc.rs`, `apps/desktop/src/`)
- **`ipc.rs` & `src/lib/bindings.ts`**: Exposed `meeting_start`, `meeting_stop`, `open_meetings_folder`, `open_meeting_file`, and the `MeetingTranscriptReady` event.
- **`src/hub/pages/Home.tsx`**: Added `MeetingCard` with live elapsed timer, **Start Meeting** / **Stop & Transcribe** buttons, **Folder** shortcut, and **Copy** / **Open file** actions for the latest transcript.
- **`src/bar/BarMenu.tsx` & `src/bar/Pill.tsx`**: Added **Start meeting** to the floating bar context menu and a **Meeting** badge + **Stop meeting** button while recording.
