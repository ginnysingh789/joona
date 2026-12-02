import { Copy, Download, FileText, Flame, FolderOpen, Gauge, Mic, Pause, Square, Type } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Keys } from "@/components/ui/kbd";
import { Card, PageHeader } from "@/components/ui/layout";
import { isMac } from "@/lib/utils";
import { commands, type HomeStats } from "@/lib/bindings";
import { formatBytes, formatNumber, greeting } from "../format";
import { useHistory } from "../history";
import { useLoad } from "../hooks";
import { useModels } from "../models";
import { shortcutKeys } from "../shortcut";
import { useHub } from "../store";
import { HistoryList } from "./home/HistoryList";

export function Home() {
  const info = useHub((s) => s.info);
  const settings = useHub((s) => s.settings);
  const version = useHistory((s) => s.version);
  const { data: stats } = useLoad(() => commands.homeStats(), [version]);
  const trigger = settings ? shortcutKeys(settings.shortcuts.trigger) : (isMac ? ["Ctrl", "Cmd"] : ["Ctrl", "Win"]);
  const doubleTap = settings?.shortcuts.doubleTapForHandsFree ?? true;

  return (
    <>
      <PageHeader
        title={greeting(new Date(), info?.firstName)}
        description={
          <>
            Hold <Keys keys={trigger} className="mx-0.5" /> in any app and talk. Let go and your words are typed.
            {doubleTap && " Double-tap for hands-free."}
          </>
        }
      />
      <StatStrip stats={stats} />
      <MeetingCard />
      <Callout />
      <HistoryList />
    </>
  );
}

function StatStrip({ stats }: { stats: HomeStats | null }) {
  const items = [
    { icon: Flame, value: stats ? formatNumber(stats.streak) : "–", label: "day streak" },
    { icon: Type, value: stats ? formatNumber(stats.wordsThisWeek) : "–", label: "words this week" },
    { icon: Gauge, value: stats?.wpm ? formatNumber(stats.wpm) : "–", label: "words per minute" },
  ];
  return (
    <div className="grid grid-cols-3 gap-3">
      {items.map(({ icon: Icon, value, label }) => (
        <Card key={label} className="flex items-center gap-3.5 px-4 py-3.5">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-ink">
            <Icon className="size-[17px]" strokeWidth={2} />
          </span>
          <span className="min-w-0">
            <span className="block text-[21px] font-semibold leading-tight tracking-[-0.01em] text-ink tabular">
              {value}
            </span>
            <span className="block truncate text-[12.5px] text-ink-soft">{label}</span>
          </span>
        </Card>
      ))}
    </div>
  );
}

/** Manual start/stop control for background meeting transcription. */
function MeetingCard() {
  const barState = useHub((s) => s.barState);
  const lastMeeting = useHub((s) => s.lastMeeting);
  const overview = useModels((s) => s.overview);
  const hasModel = overview?.models.some((m) => m.installed) ?? false;

  const recording = barState.state === "listening" && barState.mode === "meeting";
  const busy = barState.state !== "resting" && !recording;
  const processing = barState.state === "processing";

  const [elapsedSec, setElapsedSec] = useState(0);
  useEffect(() => {
    if (!recording) {
      setElapsedSec(0);
      return;
    }
    const baseMs = barState.elapsedMs;
    const started = Date.now();
    const tick = () => setElapsedSec(Math.floor((baseMs + (Date.now() - started)) / 1000));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [recording, barState.state === "listening" ? barState.elapsedMs : 0]);

  const mins = String(Math.floor(elapsedSec / 60)).padStart(2, "0");
  const secs = String(elapsedSec % 60).padStart(2, "0");

  return (
    <Card className="mt-4 px-5 py-4">
      <div className="flex items-center gap-4">
        <span
          className={
            recording
              ? "grid size-9 shrink-0 place-items-center rounded-full bg-danger/15 text-danger"
              : "grid size-9 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-ink"
          }
        >
          <Mic className="size-[17px]" strokeWidth={2} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-medium text-ink">
            {recording ? `Recording meeting (${mins}:${secs})` : processing ? "Transcribing meeting…" : "Meeting transcript"}
          </p>
          <p className="text-[12.5px] text-ink-soft">
            {recording
              ? "Capturing your mic and system audio in the background. Click Stop when the meeting ends."
              : "Start before a call to capture your mic and system audio, then save a speaker-labeled .txt file."}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            variant="ghost"
            onClick={() => void commands.openMeetingsFolder().catch((e) => toast.error(String(e)))}
          >
            <FolderOpen className="size-4" />
            Folder
          </Button>
          {recording ? (
            <Button
              variant="primary"
              onClick={() => void commands.meetingStop().catch((e) => toast.error(String(e)))}
            >
              <Square className="size-3.5 fill-current" />
              Stop &amp; Transcribe
            </Button>
          ) : (
            <Button
              variant="primary"
              disabled={!hasModel || busy}
              onClick={() => void commands.meetingStart().catch((e) => toast.error(String(e)))}
            >
              Start Meeting
            </Button>
          )}
        </div>
      </div>

      {lastMeeting && (
        <div className="mt-3 flex items-center gap-3 border-t border-line pt-3">
          <FileText className="size-4 shrink-0 text-ink-soft" />
          <span className="min-w-0 flex-1 truncate text-[12px] text-ink-soft" title={lastMeeting.path}>
            Saved: {lastMeeting.path}
          </span>
          <Button
            variant="ghost"
            onClick={() =>
              void navigator.clipboard
                .writeText(lastMeeting.text)
                .then(() => toast.success("Copied transcript"))
                .catch((e) => toast.error(String(e)))
            }
          >
            <Copy className="size-3.5" />
            Copy
          </Button>
          <Button
            variant="ghost"
            onClick={() => void commands.openMeetingFile(lastMeeting.path).catch((e) => toast.error(String(e)))}
          >
            Open file
          </Button>
        </div>
      )}
    </Card>
  );
}

/** Says what's in the way of dictating, if anything. */
function Callout() {
  const settings = useHub((s) => s.settings);
  const overview = useModels((s) => s.overview);
  const downloads = useModels((s) => s.downloads);

  if (settings?.general.paused) {
    return (
      <Card className="mt-4 flex items-center gap-4 px-5 py-4">
        <Pause className="size-5 shrink-0 text-ink-soft" />
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-medium text-ink">Joona is paused</p>
          <p className="text-[12.5px] text-ink-soft">The shortcut does nothing until you resume.</p>
        </div>
        <Button
          variant="primary"
          onClick={() => void commands.setPaused(false).catch((e) => toast.error(String(e)))}
        >
          Resume
        </Button>
      </Card>
    );
  }

  if (!overview || overview.models.some((m) => m.installed)) return null;
  const pick = overview.models.find((m) => m.id === overview.recommended) ?? overview.models[0];
  if (!pick) return null;
  const running = Object.values(downloads).some((p) => !["done", "failed", "cancelled"].includes(p.stage));
  return (
    <Card className="mt-4 overflow-hidden">
      <div className="flex items-center gap-4 bg-accent-soft/60 px-5 py-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent text-[oklch(0.22_0.03_60)]">
          <Download className="size-[18px]" strokeWidth={2.2} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-ink">
            {running ? "Your speech model is on its way" : "One download and you're ready"}
          </p>
          <p className="text-[12.5px] leading-snug text-ink-soft">
            Joona turns speech into text on this PC. {pick.name} suits your languages and this PC (
            {formatBytes(pick.downloadSize)}).
          </p>
        </div>
        {running ? (
          <Button onClick={() => useHub.getState().navigate("models")}>See progress</Button>
        ) : (
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => useHub.getState().navigate("models")}>
              All models
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                void useModels.getState().download(pick.id);
                useHub.getState().navigate("models");
              }}
            >
              Get {pick.name}
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}
