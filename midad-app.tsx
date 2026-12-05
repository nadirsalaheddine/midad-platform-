import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { createMindMap } from "@/lib/create-mindmap";
import { buildLocalMindMap } from "@/lib/local-mindmap";
import {
  DEFAULT_PROFILE,
  clearDraft,
  loadDraft,
  loadJournal,
  loadProfile,
  loadThemeDark,
  saveDraftImage,
  saveDraftPalette,
  saveDraftText,
  saveJournal,
  saveProfile,
  saveThemeDark,
  type MapOrigin,
  type MindBranch,
  type PaletteId,
  type Profile,
  type SavedMap,
} from "@/lib/midad-storage";

const PALETTES: { id: PaletteId; label: string; swatch: string; ring: string }[] = [
  { id: "nature", label: "طبيعة وبحر 🌿", swatch: "bg-gradient-to-tr from-olive to-foam", ring: "border-olive" },
  { id: "blush", label: "شوكولا وبلوش 🌸", swatch: "bg-gradient-to-tr from-chocolate to-blush", ring: "border-blush-deep" },
  { id: "sea", label: "أزرق سماوي 🌊", swatch: "bg-gradient-to-tr from-sea to-foam", ring: "border-sea" },
  { id: "royal", label: "تباين فخم ✨", swatch: "bg-gradient-to-tr from-ink via-olive to-blush", ring: "border-chocolate" },
];

const CENTRAL: Record<PaletteId, string> = {
  nature: "bg-gradient-to-br from-sea to-olive",
  blush: "bg-gradient-to-br from-chocolate to-blush-ink",
  sea: "bg-gradient-to-br from-sea-deep to-sea",
  royal: "bg-gradient-to-br from-ink via-olive to-chocolate",
};

const BRANCH_STYLE: Record<string, { border: string; badge: string; tip: string; icon: string }> = {
  olive: {
    border: "border-olive/50",
    badge: "bg-olive text-white",
    tip: "bg-olive/10 text-olive dark:bg-olive/25 dark:text-mint",
    icon: "🌿",
  },
  ocean: {
    border: "border-sea/45",
    badge: "bg-sea text-white",
    tip: "bg-sea/10 text-sea dark:bg-foam/15 dark:text-foam",
    icon: "🌊",
  },
  sky: {
    border: "border-foam",
    badge: "bg-sea text-white",
    tip: "bg-foam/35 text-sea dark:bg-foam/15 dark:text-foam",
    icon: "☁️",
  },
  chocolate: {
    border: "border-chocolate/40",
    badge: "bg-chocolate text-white",
    tip: "bg-chocolate/10 text-chocolate dark:bg-gold/15 dark:text-gold",
    icon: "🍫",
  },
  blush: {
    border: "border-blush-deep",
    badge: "bg-blush-deep text-chocolate",
    tip: "bg-blush/70 text-chocolate dark:bg-blush/15 dark:text-blush",
    icon: "🌸",
  },
};

const THEME_CYCLE = ["olive", "ocean", "blush", "sky", "chocolate"];

function MidadMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 100 100" fill="none" aria-hidden="true">
      <path d="M50 12C50 12 26 36 26 56C26 68 36 76 50 76C64 76 74 68 74 56C74 36 50 12 50 12Z" fill="#1E6091" />
      <path d="M50 12V46" stroke="#FAFAFA" strokeWidth="4" strokeLinecap="round" />
      <circle cx="50" cy="51" r="5" fill="#F4C2C2" />
      <path d="M24 44C14 42 10 32 16 24C24 26 28 34 24 44Z" fill="#556B2F" />
      <path d="M18 82C30 74 42 88 54 81C66 74 75 84 84 79" stroke="#87CEEB" strokeWidth="6" strokeLinecap="round" />
    </svg>
  );
}

function Highlighted({ text, tone }: { text: string; tone: "blush" | "sky" }) {
  const parts = String(text).split(/(\[\[[^\]]+\]\])/g);
  return (
    <>
      {parts.map((part, index) => {
        const match = /^\[\[([\s\S]+?)\]\]$/.exec(part);
        if (!match) return <span key={index}>{part}</span>;
        return (
          <span key={index} className={tone === "blush" ? "keyword-blush" : "keyword-sky"}>
            {match[1]}
          </span>
        );
      })}
    </>
  );
}

async function compressImageFile(file: File): Promise<string> {
  const draw = (source: CanvasImageSource, width: number, height: number) => {
    const max = 880;
    let targetW = width;
    let targetH = height;
    if (targetW > max) {
      targetH = Math.round((targetH * max) / targetW);
      targetW = max;
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, targetW);
    canvas.height = Math.max(1, targetH);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.68);
  };

  try {
    const bitmap = await createImageBitmap(file);
    try {
      return draw(bitmap, bitmap.width, bitmap.height);
    } finally {
      bitmap.close();
    }
  } catch {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("read"));
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.readAsDataURL(file);
    });
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("image"));
      image.src = dataUrl;
    });
    return draw(img, img.naturalWidth, img.naturalHeight);
  }
}

function kbLabel(dataUrl: string): string {
  const comma = dataUrl.indexOf(",");
  const body = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
  const kb = Math.max(1, Math.round((body.length * 3) / 4 / 1024));
  return `✓ جاهزة • ${kb} ك.ب`;
}

export function MidadApp() {
  const createMindMapFn = useServerFn(createMindMap);
  const [splashOn, setSplashOn] = useState(true);
  const [splashMounted, setSplashMounted] = useState(true);
  const [splashFull, setSplashFull] = useState(false);
  const splashLock = useRef(false);
  const [tab, setTab] = useState<"create" | "journal">("create");
  const [dark, setDark] = useState(false);
  const [profile, setProfile] = useState<Profile>(DEFAULT_PROFILE);
  const [authOpen, setAuthOpen] = useState(false);
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [lessonText, setLessonText] = useState("");
  const [instruction, setInstruction] = useState("");
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [palette, setPalette] = useState<PaletteId>("nature");
  const [loading, setLoading] = useState(false);
  const [current, setCurrent] = useState<SavedMap | null>(null);
  const [journal, setJournal] = useState<SavedMap[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [draftSaved, setDraftSaved] = useState(false);
  const [ready, setReady] = useState(false);
  const toastTimer = useRef<number | null>(null);
  const draftTimer = useRef<number | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const loadingRef = useRef<HTMLDivElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const draftReady = useRef(false);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3800);
  }, []);

  const dismissSplash = useCallback(() => {
    if (splashLock.current) return;
    splashLock.current = true;
    setSplashOn(false);
    window.setTimeout(() => setSplashMounted(false), 680);
  }, []);

  useLayoutEffect(() => {
    const on = loadThemeDark();
    document.documentElement.classList.toggle("dark", on);
    setDark(on);
  }, []);

  useEffect(() => {
    const grow = window.setTimeout(() => setSplashFull(true), 150);
    const bye = window.setTimeout(() => dismissSplash(), 1600);
    return () => {
      window.clearTimeout(grow);
      window.clearTimeout(bye);
    };
  }, [dismissSplash]);

  useEffect(() => {
    const draft = loadDraft();
    setLessonText(draft.text);
    setInstruction(draft.instruction);
    setImageDataUrl(draft.image);
    setPalette(draft.palette);
    setProfile(loadProfile());
    setJournal(loadJournal());
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const announce = draftReady.current;
    draftReady.current = true;
    if (draftTimer.current) window.clearTimeout(draftTimer.current);
    draftTimer.current = window.setTimeout(() => {
      saveDraftText(lessonText, instruction);
      if (!announce) return;
      setDraftSaved(true);
      window.setTimeout(() => setDraftSaved(false), 1600);
    }, announce ? 400 : 0);
    return () => {
      if (draftTimer.current) window.clearTimeout(draftTimer.current);
    };
  }, [ready, lessonText, instruction]);

  useEffect(() => {
    if (!ready) return;
    saveDraftImage(imageDataUrl);
  }, [ready, imageDataUrl]);

  useEffect(() => {
    if (!ready) return;
    saveDraftPalette(palette);
  }, [ready, palette]);

  useEffect(() => {
    if (!authOpen) return;
    nameRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAuthOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [authOpen]);

  useEffect(() => {
    if (loading) loadingRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [loading]);

  useEffect(() => {
    if (!current || tab !== "create") return;
    resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [current, tab]);

  function toggleDarkMode() {
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    saveThemeDark(next);
    setDark(next);
    showToast(next ? "تم تفعيل الوضع الليلي المريح 🌙" : "تم تفعيل الوضع النهاري المشرق ☀️");
  }

  function openAuth() {
    setAuthName(profile.name !== DEFAULT_PROFILE.name && profile.name !== "طالب زائر" ? profile.name : "");
    setAuthEmail(profile.email);
    setAuthOpen(true);
  }

  function submitProfile(event: FormEvent) {
    event.preventDefault();
    const name = authName.trim().slice(0, 80);
    const email = authEmail.trim().slice(0, 120);
    if (!name) return;
    const next = { name, email };
    setProfile(next);
    saveProfile(next);
    setAuthOpen(false);
    showToast(`أهلاً بك يا ${name}! تم تخصيص مساحتك بنجاح 🎓`);
  }

  function continueAsGuest() {
    const next = { name: "طالب زائر", email: "" };
    setProfile(next);
    saveProfile(next);
    setAuthOpen(false);
    showToast("مرحباً بك في مساحة التجربة السريعة ✨");
  }

  async function onPickImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      showToast("اختر ملف صورة من المعرض 🖼️");
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      showToast("الصورة كبيرة جداً، اختر صورة أصغر من 12 ميغا 📸");
      return;
    }
    try {
      showToast("جاري تجهيز وضغط الصورة بجودة مناسبة... 📸");
      const compressed = await compressImageFile(file);
      setImageDataUrl(compressed);
      showToast("تم إرفاق صورة الدرس بنجاح ✨");
    } catch {
      showToast("تعذر تحميل الصورة، يرجى اختيار صورة أخرى من المعرض ⚠️");
    }
  }

  function removeImage() {
    setImageDataUrl(null);
  }

  function clearInputs() {
    setLessonText("");
    setInstruction("");
    setImageDataUrl(null);
    clearDraft();
    showToast("تم تنظيف مساحة الإدخال ✨");
  }

  function publishMap(
    map: { title: string; summaryNote: string; branches: MindBranch[] },
    origin: MapOrigin,
  ) {
    const next: SavedMap = {
      id: Date.now(),
      date: new Date().toLocaleDateString("ar-DZ", {
        year: "numeric",
        month: "long",
        day: "numeric",
      }),
      palette,
      origin,
      title: map.title,
      summaryNote: map.summaryNote,
      branches: map.branches,
    };
    setCurrent(next);
    setTab("create");
  }

  async function generate() {
    const lesson = lessonText.trim();
    const note = instruction.trim();
    if (!lesson && !imageDataUrl) {
      showToast("من فضلك ارفع صورة الدرس من المعرض أو اكتب نصاً أولاً 🖼️✍️");
      return;
    }
    let imageBase64: string | null = null;
    if (imageDataUrl) {
      const comma = imageDataUrl.indexOf(",");
      imageBase64 = comma >= 0 ? imageDataUrl.slice(comma + 1) : null;
      if (!imageBase64 || imageBase64.length > 1_200_000) {
        showToast("الصورة كبيرة بعد التجهيز، اختر صورة أصغر 📸");
        return;
      }
    }

    setLoading(true);
    try {
      const result = await createMindMapFn({
        data: { lessonText: lesson, instruction: note, imageBase64 },
      });
      if (result.ok) {
        publishMap(result.map, "ai");
        showToast("تم رسم خريطتك الذهنية بنجاح! 🌟");
        return;
      }
      if (lesson) {
        const local = buildLocalMindMap(lesson, note);
        if (local) {
          publishMap(local, "local");
          showToast("خدمة الذكاء غير متاحة الآن، فرتّبنا خريطة أولية من نصك على جهازك 🌿");
          return;
        }
      }
      showToast(
        imageDataUrl && !lesson
          ? `${result.error}. اكتب نص الدرس إذا تعذرت قراءة الصورة.`
          : result.error,
      );
    } catch {
      if (lesson) {
        const local = buildLocalMindMap(lesson, note);
        if (local) {
          publishMap(local, "local");
          showToast("تعذر الاتصال الآن، فرتّبنا خريطة أولية من نصك على جهازك 🌿");
          return;
        }
      }
      showToast("تعذر الاتصال بالخادم حالياً، يرجى إعادة المحاولة بعد لحظات 🔄");
    } finally {
      setLoading(false);
    }
  }

  function saveCurrentMap() {
    if (!current) return;
    if (journal.some((item) => item.id === current.id)) {
      showToast("هذه الخريطة محفوظة مسبقاً في يومياتك 🗂️");
      return;
    }
    const next = [current, ...journal];
    setJournal(next);
    if (!saveJournal(next)) {
      showToast("تعذّر الحفظ لأن مساحة المتصفح امتلأت. احذف خرائط قديمة ثم أعد المحاولة");
      setJournal(journal);
      return;
    }
    showToast("تم حفظ الخريطة في يومياتك بنجاح! 🎉🗂️");
  }

  function openSaved(id: number) {
    const item = journal.find((entry) => entry.id === id);
    if (!item) return;
    setPalette(item.palette);
    setCurrent(item);
    setTab("create");
    showToast("تم فتح الخريطة من يومياتك 📖✨");
  }

  function deleteSaved(id: number) {
    const next = journal.filter((item) => item.id !== id);
    if (!saveJournal(next)) {
      showToast("تعذّر تحديث اليوميات");
      return;
    }
    setJournal(next);
    showToast("تم حذف الملخص من اليوميات 🗑️");
  }

  async function downloadMap() {
    const node = boardRef.current;
    if (!node || !current) return;
    showToast("جاري تجهيز صورة خريطتك الذهنية بجودة عالية... 🎨");
    try {
      const { toPng } = await import("html-to-image");
      const isDark = document.documentElement.classList.contains("dark");
      const dataUrl = await toPng(node, {
        pixelRatio: 2,
        skipFonts: true,
        backgroundColor: isDark ? "#1E1E1E" : "#FFFFFF",
      });
      const link = document.createElement("a");
      link.download = `خريطة-مداد-${Date.now()}.png`;
      link.href = dataUrl;
      link.click();
      showToast("تم تحميل الخريطة الذهنية كصورة PNG في جهازك! 📥🖼️");
    } catch {
      showToast("تعذّر تصدير الصورة حالياً، يمكنك أخذ لقطة شاشة مباشرة 📸");
    }
  }

  const count = journal.length;
  const navCreateOn = tab === "create";

  return (
    <div className="flex min-h-screen flex-col">
      {splashMounted ? (
        <div
          onClick={dismissSplash}
          className={`fixed inset-0 z-50 flex cursor-pointer flex-col items-center justify-center bg-cream transition-opacity duration-700 dark:bg-ink ${splashOn ? "" : "pointer-events-none opacity-0"}`}
        >
          <div className="animate-glow pointer-events-none absolute top-1/4 left-1/4 h-72 w-72 rounded-full bg-foam/30 blur-3xl" />
          <div className="animate-glow pointer-events-none absolute right-1/4 bottom-1/4 h-80 w-80 rounded-full bg-olive/20 blur-3xl" />
          <div className="animate-glow pointer-events-none absolute top-1/3 right-1/3 h-64 w-64 rounded-full bg-blush/35 blur-3xl" />
          <div className="animate-card relative z-10 flex flex-col items-center px-6 text-center">
            <div className="ios-glass animate-float mb-6 flex h-28 w-28 items-center justify-center rounded-ios-lg border-2 border-white/80 shadow-ios dark:border-white/10">
              <MidadMark className="h-16 w-16" />
            </div>
            <h1 className="mb-2 bg-gradient-to-l from-sea via-olive to-chocolate bg-clip-text text-5xl font-black tracking-tight text-transparent dark:from-foam dark:via-mint dark:to-blush">
              مِـداد
            </h1>
            <p className="mb-8 max-w-md text-base font-semibold text-chocolate/75 sm:text-lg dark:text-mist">
              حيث تتحول دروسك إلى خرائط ذهنية نابضة بالحياة والتركيز ✨🌿
            </p>
            <div className="mb-5 h-2 w-48 overflow-hidden rounded-full bg-chocolate/10 dark:bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-l from-sea via-olive to-blush-deep transition-all duration-1000 ease-out"
                style={{ width: splashFull ? "100%" : "15%" }}
              />
            </div>
            <button
              type="button"
              onClick={dismissSplash}
              className="rounded-full bg-white/80 px-5 py-2.5 text-xs font-bold text-chocolate shadow-sm transition hover:bg-blush/30 dark:bg-white/10 dark:text-paper"
            >
              دخول سريع للمنصة ←
            </button>
          </div>
        </div>
      ) : null}

      <header className="sticky top-3 z-40 mx-auto w-full max-w-6xl px-3 sm:px-6">
        <div className="ios-glass flex items-center justify-between gap-2 rounded-ios-lg px-3.5 py-2.5 shadow-ios sm:px-6 sm:py-3">
          <button type="button" onClick={() => setTab("create")} className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/60 bg-gradient-to-br from-sea/15 via-olive/15 to-blush/30 sm:h-11 sm:w-11 dark:border-white/10 dark:from-foam/20 dark:to-blush/20">
              <MidadMark className="h-6 w-6 sm:h-7 sm:w-7" />
            </span>
            <span className="min-w-0 text-start">
              <span className="block text-lg leading-none font-black tracking-tight text-chocolate sm:text-2xl dark:text-white">
                مِـداد
              </span>
              <span className="mt-0.5 block text-xs font-bold whitespace-nowrap text-olive dark:text-foam">
                رفيقك الذكي للتفوق
              </span>
            </span>
          </button>

          <nav className="hidden items-center rounded-full bg-chocolate/5 p-1.5 md:flex dark:bg-white/5">
            <button
              type="button"
              onClick={() => setTab("create")}
              className={`rounded-full px-5 py-2 text-sm font-bold transition ${navCreateOn ? "bg-white text-sea shadow-sm dark:bg-elevated dark:text-foam" : "text-chocolate/70 hover:text-chocolate dark:text-mist"}`}
            >
              ✨ صانع الخرائط
            </button>
            <button
              type="button"
              onClick={() => setTab("journal")}
              className={`flex items-center gap-2 rounded-full px-5 py-2 text-sm font-bold transition ${!navCreateOn ? "bg-white text-sea shadow-sm dark:bg-elevated dark:text-foam" : "text-chocolate/70 hover:text-chocolate dark:text-mist"}`}
            >
              <span>🗂️ يومياتي وسلتي</span>
              <span className="rounded-full bg-blush/60 px-2 py-0.5 text-xs font-extrabold text-chocolate">{count}</span>
            </button>
          </nav>

          <div className="flex min-w-0 items-center gap-1.5 sm:gap-3">
            <button
              type="button"
              onClick={toggleDarkMode}
              aria-label="تبديل الوضع الليلي"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-chocolate/5 text-chocolate transition hover:bg-foam/25 dark:bg-white/10 dark:text-gold"
            >
              {dark ? (
                <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="12" cy="12" r="5" />
                  <path strokeLinecap="round" d="M12 1v2m0 18v2M4.22 4.22l1.42 1.42m12.72 12.72l1.42 1.42M1 12h2m18 0h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
                </svg>
              ) : (
                <svg className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" />
                </svg>
              )}
            </button>
            <button
              type="button"
              onClick={openAuth}
              className="flex min-w-0 items-center gap-2 rounded-full bg-gradient-to-l from-olive to-sea py-1 pr-1.5 pl-3 text-white shadow-md transition hover:scale-[1.02] active:scale-95 sm:py-1.5 sm:pr-2 sm:pl-4"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/25 text-sm font-black">
                {profile.name.charAt(0) || "🎓"}
              </span>
              <span className="max-w-24 truncate text-xs font-bold sm:max-w-36 sm:text-sm">{profile.name}</span>
            </button>
          </div>
        </div>

        <div className="mt-2.5 flex items-center justify-center gap-2 md:hidden">
          <button
            type="button"
            onClick={() => setTab("create")}
            className={`flex-1 rounded-full py-2.5 text-xs font-extrabold ${navCreateOn ? "bg-white text-sea shadow-ios dark:bg-elevated dark:text-foam" : "ios-glass text-chocolate dark:text-paper"}`}
          >
            ✨ صانع الخرائط
          </button>
          <button
            type="button"
            onClick={() => setTab("journal")}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-full py-2.5 text-xs font-extrabold ${!navCreateOn ? "bg-white text-sea shadow-ios dark:bg-elevated dark:text-foam" : "ios-glass text-chocolate dark:text-paper"}`}
          >
            <span>🗂️ يومياتي</span>
            <span className="rounded-full bg-blush px-2 py-0.5 text-xs font-black text-chocolate">{count}</span>
          </button>
        </div>
      </header>

      {toast ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-4 left-1/2 z-[70] flex w-max max-w-[92vw] -translate-x-1/2 items-center gap-2.5 rounded-2xl border border-white/15 bg-chocolate/95 px-5 py-3 text-xs leading-relaxed font-bold text-white shadow-2xl sm:text-sm dark:bg-elevated/95"
        >
          <span aria-hidden="true">✨</span>
          <span>{toast}</span>
        </div>
      ) : null}

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-16 sm:px-6">
        {tab === "create" ? (
          <section className="animate-card space-y-8">
            <div className="relative overflow-hidden rounded-ios-xl border border-white/80 bg-gradient-to-bl from-foam/25 via-white to-blush/30 p-6 shadow-ios sm:p-8 dark:border-white/10 dark:from-sea/25 dark:via-card dark:to-olive/20">
              <div className="relative z-10 max-w-3xl space-y-2.5">
                <div className="inline-flex items-center gap-2 rounded-full bg-olive/15 px-3.5 py-1 text-xs font-extrabold text-olive dark:bg-olive/30 dark:text-mint">
                  <span>🌿</span>
                  <span>مساحة الدراسة الذكية • حفظ تلقائي لمسودتك</span>
                </div>
                <h2 className="text-2xl leading-snug font-black text-chocolate sm:text-3xl dark:text-white">
                  أهلاً بك <span className="text-sea dark:text-foam">{profile.name}</span>! ارفع صورة درسك أو
                  اكتبه ودع «مِداد» يرسم لك خريطة التفوق 🎨
                </h2>
                <p className="text-sm leading-relaxed font-medium text-chocolate/75 sm:text-base dark:text-mist">
                  اختر صورة من معرض هاتفك أو التقطها بالكاميرا، أو اكتب نص الدرس مباشرة، وسأحوله إلى خريطة ذهنية
                  ملونة ومسطّرة تحت أهم المصطلحات.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="ios-glass space-y-5 rounded-ios-xl p-6 shadow-ios sm:p-7 lg:col-span-7">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="flex items-center gap-2 text-lg font-black text-chocolate dark:text-white">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-foam/30 text-sm text-sea dark:text-foam">
                      1
                    </span>
                    أدخل محتوى درسك
                  </h3>
                  <button type="button" onClick={clearInputs} className="text-xs font-bold text-danger hover:underline">
                    مسح الكل 🗑️
                  </button>
                </div>

                <div className="space-y-4 rounded-ios-lg border-2 border-dashed border-sea/35 bg-white/70 p-5 dark:border-foam/30 dark:bg-ink/60">
                  <input ref={galleryRef} type="file" accept="image/*" className="hidden" onChange={onPickImage} />
                  <input
                    ref={cameraRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={onPickImage}
                  />
                  {imageDataUrl ? (
                    <div className="text-center">
                      <img
                        src={imageDataUrl}
                        alt="معاينة الدرس"
                        className="mx-auto max-h-64 rounded-ios border border-white/80 object-contain shadow-md dark:border-white/10"
                      />
                      <div className="mt-3 flex items-center justify-center gap-2">
                        <span className="rounded-full bg-olive/15 px-3 py-1 text-xs font-bold text-olive dark:text-mint">
                          {kbLabel(imageDataUrl)}
                        </span>
                        <button
                          type="button"
                          onClick={removeImage}
                          className="rounded-full bg-danger px-3.5 py-1 text-xs font-bold text-white"
                        >
                          حذف الصورة ✕
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3 py-1 text-center">
                      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-[22px] bg-gradient-to-tr from-foam/30 to-blush/40 text-sea dark:text-foam">
                        <svg className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24" aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                        </svg>
                      </div>
                      <p className="text-sm font-extrabold text-chocolate dark:text-white">أرفق صورة صفحة الكراس أو الكتاب</p>
                      <p className="text-xs text-chocolate/65 dark:text-mist">
                        اختر صورة جاهزة من المعرض مباشرة دون مغادرة الصفحة، أو التقط صورة جديدة
                      </p>
                      <div className="flex flex-col items-center justify-center gap-3 pt-2 sm:flex-row">
                        <button
                          type="button"
                          onClick={() => galleryRef.current?.click()}
                          className="flex w-full flex-1 items-center justify-center gap-2 rounded-full bg-gradient-to-l from-sea to-olive px-5 py-3 text-xs font-extrabold text-white shadow-md sm:text-sm"
                        >
                          <span>🖼️</span>
                          <span>رفع صورة من المعرض</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => cameraRef.current?.click()}
                          className="flex w-full flex-1 items-center justify-center gap-2 rounded-full border border-chocolate/15 bg-white px-5 py-3 text-xs font-extrabold text-chocolate shadow-sm sm:text-sm dark:border-white/15 dark:bg-elevated dark:text-white"
                        >
                          <span>📸</span>
                          <span>التقاط بالكاميرا</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <label htmlFor="lesson-text" className="text-xs font-extrabold text-chocolate/80 dark:text-mist">
                      أو اكتب / ألصق نص الدرس هنا مباشرة ✍️:
                    </label>
                    <span className={`text-xs font-bold text-olive transition-opacity dark:text-mint ${draftSaved ? "opacity-100" : "opacity-0"}`}>
                      ✓ محفوظ تلقائياً
                    </span>
                  </div>
                  <textarea
                    id="lesson-text"
                    rows={5}
                    maxLength={10000}
                    value={lessonText}
                    onChange={(event) => setLessonText(event.target.value)}
                    placeholder="اكتب فقرات درسك هنا... يتم حفظ مسودتك تلقائياً في المتصفح حتى لا يضيع حرف واحد 🌿"
                    className="w-full resize-none rounded-ios border border-chocolate/15 bg-white/95 p-4 text-sm font-medium text-chocolate placeholder:text-chocolate/40 focus:ring-2 focus:ring-sea focus:outline-none dark:border-white/10 dark:bg-ink dark:text-white dark:placeholder:text-mist/70"
                  />
                </div>
              </div>

              <div className="ios-glass flex flex-col justify-between space-y-5 rounded-ios-xl p-6 shadow-ios sm:p-7 lg:col-span-5">
                <div className="space-y-5">
                  <h3 className="flex items-center gap-2 text-lg font-black text-chocolate dark:text-white">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-blush/50 text-sm text-chocolate">
                      2
                    </span>
                    توجيهاتك الذكية والألوان
                  </h3>
                  <div>
                    <label htmlFor="instruction" className="mb-2 block text-xs font-extrabold text-chocolate/80 dark:text-mist">
                      ملاحظة خفيفة لمِداد (اختياري) 💬:
                    </label>
                    <input
                      id="instruction"
                      type="text"
                      maxLength={400}
                      value={instruction}
                      onChange={(event) => setInstruction(event.target.value)}
                      placeholder="مثال: لخص الجزء الأول فقط واحذف الأمثلة الطويلة..."
                      className="w-full rounded-ios border border-chocolate/15 bg-white/95 px-4 py-3 text-sm font-medium text-chocolate placeholder:text-chocolate/40 focus:ring-2 focus:ring-olive focus:outline-none dark:border-white/10 dark:bg-ink dark:text-white dark:placeholder:text-mist/70"
                    />
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setInstruction("لخص بأسلوب مختصر جداً وركز على التعاريف")}
                        className="rounded-full bg-olive/10 px-3 py-1 text-xs font-bold text-olive hover:bg-olive/20 dark:bg-olive/25 dark:text-mint"
                      >
                        + ركز على التعاريف
                      </button>
                      <button
                        type="button"
                        onClick={() => setInstruction("احذف الأمثلة الطويلة واستخرج العناصر الأساسية فقط")}
                        className="rounded-full bg-sea/10 px-3 py-1 text-xs font-bold text-sea hover:bg-sea/20 dark:bg-foam/20 dark:text-foam"
                      >
                        + احذف الأمثلة الطويلة
                      </button>
                    </div>
                  </div>
                  <div>
                    <p className="mb-2.5 text-xs font-extrabold text-chocolate/80 dark:text-mist">اختر طابع ألوان الخريطة الذهنية 🎨:</p>
                    <div className="grid grid-cols-2 gap-2.5">
                      {PALETTES.map((item) => {
                        const active = palette === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setPalette(item.id)}
                            className={`flex items-center gap-2.5 rounded-ios border-2 p-3 text-start transition ${active ? `${item.ring} bg-white shadow-sm dark:bg-ink` : "border-transparent bg-white/70 hover:border-chocolate/15 dark:bg-ink/70"}`}
                          >
                            <span className={`h-5 w-5 shrink-0 rounded-full ${item.swatch}`} />
                            <span className="text-xs font-extrabold text-chocolate dark:text-white">{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  id="generate-btn"
                  onClick={() => void generate()}
                  disabled={loading}
                  className="flex w-full items-center justify-center gap-3 rounded-ios-lg bg-gradient-to-l from-sea via-olive to-chocolate px-6 py-4 text-base font-black text-white shadow-lg transition hover:opacity-95 active:scale-[0.98] disabled:opacity-60"
                >
                  <svg className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.3" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09z" />
                  </svg>
                  <span>{loading ? "جارٍ الرسم..." : "حوّل الدرس إلى خريطة ذهنية"}</span>
                </button>
              </div>
            </div>

            {loading ? (
              <div ref={loadingRef} className="ios-glass animate-card space-y-4 rounded-ios-xl p-10 text-center shadow-ios">
                <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-[28px] bg-gradient-to-tr from-foam/30 via-olive/20 to-blush/40">
                  <svg className="h-10 w-10 animate-spin text-sea dark:text-foam" fill="none" viewBox="0 0 24 24" aria-hidden="true">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                </div>
                <h4 className="text-xl font-black text-chocolate dark:text-white">مِداد يقرأ درسك ويرسم خريطتك الذهنية... 🖋️✨</h4>
                <p className="mx-auto max-w-md text-sm text-chocolate/70 dark:text-mist">
                  نقوم الآن باستخراج الكلمات المفتاحية، تسطير المصطلحات الهامة، وتحديد نقاط التركيز للاختبار.
                </p>
              </div>
            ) : null}

            {current ? (
              <div ref={resultRef} className="animate-card space-y-6">
                <div className="flex flex-col items-center justify-between gap-4 rounded-ios-lg bg-gradient-to-l from-olive to-sea p-5 text-white shadow-ios sm:flex-row sm:p-6">
                  <div className="flex items-center gap-4 text-center sm:text-start">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/20 text-2xl">🎓</div>
                    <div>
                      <h4 className="text-base font-black sm:text-lg">
                        {current.origin === "local"
                          ? "رتّبنا خريطة أولية من نصك على جهازك. راجعها في كراسك، وعندما تتاح خدمة الذكاء أعد التوليد لنسخة أدق."
                          : "ها هي خريطتك الذهنية جاهزة! قم بكتابتها في كراسك، احفظها، وادرسها جيداً.. النجاح ينتظرك! ✨"}
                      </h4>
                      <p className="mt-0.5 text-xs text-white/90 sm:text-sm">
                        الكلمات المسطّرة بالألوان هي مفاتيح الإجابة النموذجية في الامتحان.
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2.5">
                    <button
                      type="button"
                      onClick={saveCurrentMap}
                      className="flex items-center gap-2 rounded-full bg-white px-4 py-2.5 text-xs font-extrabold text-chocolate shadow-md transition hover:bg-blush active:scale-95 sm:text-sm"
                    >
                      <span>🗂️</span>
                      <span>حفظ في يومياتي</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void downloadMap()}
                      className="flex items-center gap-2 rounded-full bg-chocolate px-4 py-2.5 text-xs font-extrabold text-white shadow-md transition hover:opacity-90 active:scale-95 sm:text-sm"
                    >
                      <span>📥</span>
                      <span>تحميل كصورة PNG</span>
                    </button>
                  </div>
                </div>

                <div
                  ref={boardRef}
                  className="mindmap-grid relative overflow-hidden rounded-ios-xl border-2 border-chocolate/10 bg-white p-6 shadow-ios sm:p-10 dark:border-white/10 dark:bg-card"
                >
                  <div className="mb-6 flex items-center justify-between border-b border-chocolate/10 pb-4 dark:border-white/10">
                    <div className="flex items-center gap-2">
                      <span className="h-3 w-3 rounded-full bg-blush-deep" />
                      <span className="h-3 w-3 rounded-full bg-foam" />
                      <span className="h-3 w-3 rounded-full bg-olive" />
                      <span className="ms-2 text-xs font-bold text-chocolate/60 dark:text-mist">{current.date}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs font-black text-sea dark:text-foam">
                      <span>مِـداد • خريطة ذهنية</span>
                      <span>🖋️</span>
                    </div>
                  </div>

                  <div className="relative z-10 mb-8 flex flex-col items-center text-center">
                    <div className={`w-full max-w-2xl rounded-ios-xl border-4 border-white p-6 text-white shadow-xl sm:p-7 dark:border-elevated ${CENTRAL[current.palette] ?? CENTRAL.nature}`}>
                      <span className="mb-2 inline-block rounded-full bg-white/20 px-3 py-1 text-xs font-extrabold">
                        الموضوع الرئيسي للدرس 🎯
                      </span>
                      <h2 className="mb-2 text-2xl leading-snug font-black sm:text-3xl">{current.title}</h2>
                      <p className="text-xs leading-relaxed font-medium text-white/95 sm:text-sm">{current.summaryNote}</p>
                    </div>
                    <svg className="h-12 w-full max-w-3xl text-sea/40 dark:text-foam/40" viewBox="0 0 600 50" fill="none" preserveAspectRatio="none" aria-hidden="true">
                      <path d="M300 0 V22" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                      <path d="M90 48 C90 22, 300 22, 300 22 C300 22, 510 22, 510 48" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                      <path d="M300 22 V48" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                    </svg>
                  </div>

                  <div className="relative z-10 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                    {current.branches.map((branch, index) => {
                      const style = BRANCH_STYLE[branch.colorTheme] ?? BRANCH_STYLE[THEME_CYCLE[index % THEME_CYCLE.length]] ?? BRANCH_STYLE.olive;
                      const tone = index % 2 === 0 ? "blush" : "sky";
                      return (
                        <article
                          key={`${branch.heading}-${index}`}
                          className={`flex flex-col justify-between space-y-3 rounded-ios-lg border-2 bg-white/95 p-5 shadow-ios transition hover:shadow-ios-hover dark:bg-elevated/95 ${style.border}`}
                        >
                          <div className="space-y-3.5">
                            <div className="flex items-center gap-3">
                              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl text-base shadow-sm ${style.badge}`}>
                                {style.icon}
                              </span>
                              <h4 className="text-base leading-snug font-black text-chocolate dark:text-white">{branch.heading}</h4>
                            </div>
                            <ul className="space-y-2.5">
                              {branch.points.map((point, pointIndex) => (
                                <li key={pointIndex} className="flex items-start gap-2.5 text-sm leading-relaxed font-semibold text-chocolate/90 dark:text-paper">
                                  <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-olive dark:bg-foam" />
                                  <span>
                                    <Highlighted text={point} tone={tone} />
                                  </span>
                                </li>
                              ))}
                            </ul>
                          </div>
                          {branch.focusTip ? (
                            <div className="mt-4 border-t border-chocolate/10 pt-3 dark:border-white/10">
                              <div className={`flex items-start gap-2 rounded-2xl p-3 text-xs leading-relaxed font-extrabold ${style.tip}`}>
                                <span className="shrink-0">🎯</span>
                                <span>
                                  عليمن تركز: <Highlighted text={branch.focusTip} tone={tone === "blush" ? "sky" : "blush"} />
                                </span>
                              </div>
                            </div>
                          ) : null}
                        </article>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : null}
          </section>
        ) : (
          <section className="animate-card space-y-6">
            <div className="ios-glass flex flex-col justify-between gap-4 rounded-ios-xl p-6 shadow-ios sm:flex-row sm:items-center">
              <div>
                <h2 className="flex items-center gap-2.5 text-2xl font-black text-chocolate dark:text-white">🗂️ يومياتي وسلة ملخصاتي</h2>
                <p className="mt-1 text-sm text-chocolate/70 dark:text-mist">
                  كل خرائطك الذهنية محفوظة هنا مرتبة بالتاريخ لتعود إليها وتراجعها في أي وقت.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTab("create")}
                className="self-start rounded-full bg-gradient-to-l from-sea to-olive px-5 py-3 text-sm font-extrabold text-white shadow-md sm:self-auto"
              >
                + إنشاء خريطة جديدة
              </button>
            </div>

            {journal.length === 0 ? (
              <div className="ios-glass space-y-4 rounded-ios-xl p-12 text-center shadow-ios">
                <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-[28px] bg-foam/20 text-4xl text-sea dark:text-foam">📓</div>
                <h3 className="text-xl font-black text-chocolate dark:text-white">سلة يومياتك فارغة حالياً</h3>
                <p className="mx-auto max-w-md text-sm text-chocolate/70 dark:text-mist">
                  ابدأ بتلخيص أول درس لك الآن، واضغط على «حفظ في يومياتي» لبناء مكتبتك الدراسية الخاصة!
                </p>
                <button type="button" onClick={() => setTab("create")} className="rounded-full bg-olive px-6 py-3 text-sm font-extrabold text-white shadow-md">
                  ابدأ أول ملخص الآن ✨
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                {journal.map((item) => (
                  <article key={item.id} className="ios-glass flex flex-col justify-between space-y-4 rounded-ios-xl border border-white/80 p-6 shadow-ios transition hover:shadow-ios-hover dark:border-white/10">
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded-full bg-foam/25 px-3 py-1 text-xs font-extrabold text-sea dark:text-foam">📅 {item.date}</span>
                        <button
                          type="button"
                          onClick={() => deleteSaved(item.id)}
                          title="حذف من اليوميات"
                          className="flex h-8 w-8 items-center justify-center rounded-full bg-danger/10 text-xs text-danger transition hover:bg-danger hover:text-white"
                        >
                          ✕
                        </button>
                      </div>
                      <h4 className="line-clamp-2 text-lg font-black text-chocolate dark:text-white">{item.title}</h4>
                      <p className="line-clamp-2 text-xs leading-relaxed text-chocolate/70 dark:text-mist">{item.summaryNote}</p>
                    </div>
                    <div className="flex items-center justify-between border-t border-chocolate/10 pt-3 dark:border-white/10">
                      <span className="text-xs font-bold text-olive dark:text-mint">{item.branches.length} فروع رئيسية 🌿</span>
                      <button
                        type="button"
                        onClick={() => openSaved(item.id)}
                        className="rounded-full bg-chocolate px-4 py-2 text-xs font-extrabold text-white transition hover:opacity-90 dark:bg-sea"
                      >
                        فتح الخريطة ←
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      <footer className="mt-auto border-t border-chocolate/10 bg-white/50 px-4 py-8 backdrop-blur-md dark:border-white/10 dark:bg-card/50">
        <div className="mx-auto flex max-w-6xl flex-col items-center space-y-3 text-center">
          <div className="flex items-center gap-2">
            <MidadMark className="h-6 w-6" />
            <span className="text-base font-black text-chocolate dark:text-white">منصة مِـداد التعليمية</span>
          </div>
          <div className="inline-flex items-center gap-2 rounded-full border border-chocolate/10 bg-gradient-to-l from-blush/30 via-white to-foam/25 px-5 py-2.5 shadow-sm dark:border-white/10 dark:from-olive/20 dark:via-elevated dark:to-sea/20">
            <span className="text-xs font-extrabold text-chocolate sm:text-sm dark:text-paper">
              صُمّم وابتُكر من طرف: <span className="font-black text-sea dark:text-foam">نذير صلاح الدين أبحري</span> ✨
            </span>
          </div>
        </div>
      </footer>

      {authOpen ? (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm"
          onClick={() => setAuthOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="auth-title"
            onClick={(event) => event.stopPropagation()}
            className="ios-glass animate-card relative w-full max-w-md space-y-6 rounded-ios-xl border border-white/80 bg-white p-7 shadow-2xl dark:border-white/10 dark:bg-card"
          >
            <button
              type="button"
              onClick={() => setAuthOpen(false)}
              className="absolute top-5 left-5 flex h-9 w-9 items-center justify-center rounded-full bg-chocolate/10 font-bold text-chocolate transition hover:bg-danger hover:text-white dark:bg-white/10 dark:text-white"
              aria-label="إغلاق"
            >
              ✕
            </button>
            <div className="space-y-2 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-[24px] bg-gradient-to-tr from-sea/20 via-olive/20 to-blush/40 text-3xl">
                🎓
              </div>
              <h3 id="auth-title" className="text-2xl font-black text-chocolate dark:text-white">
                فضاء الطالب في مِـداد
              </h3>
              <p className="text-xs text-chocolate/70 sm:text-sm dark:text-mist">
                سجّل اسمك وبريدك لحفظ يومياتك وخرائطك الذهنية باسمك، أو ادخل كزائر بنقرة واحدة.
              </p>
            </div>
            <form onSubmit={submitProfile} className="space-y-4">
              <div>
                <label htmlFor="auth-name" className="mb-1.5 block text-xs font-extrabold text-chocolate dark:text-paper">
                  الاسم الكامل أو اللقب الدراسي ✨
                </label>
                <input
                  ref={nameRef}
                  id="auth-name"
                  required
                  maxLength={80}
                  value={authName}
                  onChange={(event) => setAuthName(event.target.value)}
                  placeholder="مثال: سارة بن علي / أمين..."
                  className="w-full rounded-ios border border-chocolate/15 bg-cream px-4 py-3 text-sm font-bold text-chocolate focus:ring-2 focus:ring-sea focus:outline-none dark:border-white/10 dark:bg-ink dark:text-white"
                />
              </div>
              <div>
                <label htmlFor="auth-email" className="mb-1.5 block text-xs font-extrabold text-chocolate dark:text-paper">
                  البريد الإلكتروني أو المستوى الدراسي (اختياري) 📧
                </label>
                <input
                  id="auth-email"
                  maxLength={120}
                  value={authEmail}
                  onChange={(event) => setAuthEmail(event.target.value)}
                  placeholder="مثال: student@email.com أو بكالوريا..."
                  className="w-full rounded-ios border border-chocolate/15 bg-cream px-4 py-3 text-sm font-medium text-chocolate focus:ring-2 focus:ring-olive focus:outline-none dark:border-white/10 dark:bg-ink dark:text-white"
                />
              </div>
              <button type="submit" className="w-full rounded-ios bg-gradient-to-l from-sea to-olive py-3.5 text-sm font-black text-white shadow-lg hover:opacity-95">
                حفظ الدخول وتخصيص حسابي 🚀
              </button>
              <button
                type="button"
                onClick={continueAsGuest}
                className="w-full rounded-ios bg-chocolate/5 py-2.5 text-xs font-bold text-chocolate/80 transition hover:bg-chocolate/10 dark:bg-white/5 dark:text-mist"
              >
                المتابعة كزائر سريع ✨
              </button>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
