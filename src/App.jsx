import {
  lazy,
  startTransition,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import AppRail from "./components/AppRail";
import ProblemWorkspace from "./components/ProblemWorkspace";
import ProgressPanel from "./components/ProgressPanel";
import ReviewStatsStrip from "./components/ReviewStatsStrip";
import StatsStrip from "./components/StatsStrip";
import Taxonomy from "./components/Taxonomy";
import TitleBar from "./components/TitleBar";
import RatingModeControl from "./components/RatingModeControl";
import { selectRatingView } from "./lib/rating-view";
import { getTrainingProfile, normalizeHandle } from "../electron/shared/training-profile.mjs";
import TopBar from "./components/TopBar";
import WorkbenchLayout from "./components/WorkbenchLayout";
import WallpaperStage from "./components/WallpaperStage";
import { useI18n } from "./i18n";
import { BUILT_IN_WALLPAPERS, DEFAULT_WALLPAPER_ID, WALLPAPER_LIBRARY_COUNTS } from "./data/wallpapers";
import {
  chooseCustomWallpaper,
  clearCustomWallpaper,
  loadCustomWallpaper,
  loadLocalWallpaperLibrary,
  updateCustomWallpaperMetadata,
} from "./lib/appearance";
import { addStudyPlanProblem, addStudyPlanTemplate, getStudyPlan, onStudyPlanChanged, openStudyPlanWindow, removeStudyPlanItem, reorderStudyPlan, setStudyPlanStatus } from "./lib/study-plan";
import { openStudyTimerWindow } from "./lib/study-timer";
import {
  loadFavorites,
  loadInitialData,
  problemKey,
  saveFavorites,
  syncCodeforces,
} from "./lib/codeforces";
import {
  exportAllData,
  getDataCenterStatus,
  importAllData,
  loadStudyData,
  openBackupFolder,
  saveProblemNote as saveProblemNoteData,
  saveProblemLists,
  saveStudyData,
} from "./lib/study";
import {
  buildSubmissionMap,
  buildTagCounts,
  displayTag,
  getOverview,
  getRecentActivity,
  normalizeTag,
} from "./lib/stats";

const AppearanceDrawer = lazy(() => import("./components/AppearanceDrawer"));
const ContestCenterPage = lazy(() => import("./components/ContestCenterPage"));
const ContestReplayPage = lazy(() => import("./components/ContestReplayPage"));
const DataCenter = lazy(() => import("./components/DataCenter"));
const ProblemNoteDrawer = lazy(() => import("./components/ProblemNoteDrawer"));
const ReviewLibrary = lazy(() => import("./components/ReviewLibrary"));
const StudyPlan = lazy(() => import("./components/StudyPlan"));
const TemplateLibrary = lazy(() => import("./components/TemplateLibrary"));
const TodayTraining = lazy(() => import("./components/TodayTraining"));
const CustomTraining = lazy(() => import("./components/CustomTraining"));
const TrainingAnalytics = lazy(() => import("./components/TrainingAnalytics"));

const PAGE_SIZE = 14;
const DEFAULT_RATING_RANGE = [800, 3500];
const DEFAULT_PANEL_ORDER = ["taxonomy", "problems", "progress"];
const PANEL_LAYOUT_KEY = "cf-compass-panel-layout-v1";

function contestDiffMockEnabled() {
  return (
    import.meta.env.DEV &&
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("mock") === "contest-diff"
  );
}
function chooseNextWallpaperId(settings, currentId, wallpapers) {
  const wallpaperIds = wallpapers.map((wallpaper) => wallpaper.id);
  const wallpaperIdSet = new Set(wallpaperIds);
  const favoriteIds = (settings.wallpaperFavorites || []).filter((id) =>
    wallpaperIdSet.has(id),
  );
  const pool = favoriteIds.length ? favoriteIds : wallpaperIds;
  const alternatives = pool.filter((id) => id !== currentId);
  return alternatives[Math.floor(Math.random() * alternatives.length)] || pool[0];
}

function applyRotatedWallpaper(settings, pageId, wallpapers) {
  const currentId = settings.usePageWallpapers
    ? settings.pageWallpapers?.[pageId] || settings.wallpaperId
    : settings.wallpaperId;
  const nextId = chooseNextWallpaperId(settings, currentId, wallpapers);
  if (!nextId || nextId === currentId) return settings;
  return settings.usePageWallpapers
    ? {
        ...settings,
        pageWallpapers: {
          ...(settings.pageWallpapers || {}),
          [pageId]: nextId,
        },
      }
    : { ...settings, wallpaperId: nextId };
}

const pageMeta = {
  "custom-training": ["自定义训练赛", "从题库、收藏或目标题单组题，限时训练并回看本场结果"],
  library: ["题库工作台", "筛选、追踪并完成下一道值得做的题"],
  today: ["今日训练", "复习该复习的，补强最值得补强的"],
  plan: ["计划题单", "把想刷的题排进清单，用完成轨迹推动下一步"],
  review: ["复习库", "回看刷过的题，让每次 AC 都留下轨迹"],
  contests: ["赛事复盘", "正式与虚拟参赛的独立复盘、时间线和补题进度"],
  "contest-center": ["赛事中心", "浏览全部 Codeforces 场次，找到最适合现在的下一场"],
  templates: ["模板库", "管理算法源码模板与 VS Code 代码模板"],
  analytics: ["训练分析", "用真实数据看见长期进步与下一步突破口"],
  data: ["数据中心", "可靠同步、迁移并保护你的训练记录"],
};

function loadPanelOrder() {
  try {
    const savedOrder = JSON.parse(localStorage.getItem(PANEL_LAYOUT_KEY));
    const isValid =
      Array.isArray(savedOrder) &&
      savedOrder.length === DEFAULT_PANEL_ORDER.length &&
      DEFAULT_PANEL_ORDER.every((panelId) => savedOrder.includes(panelId));
    return isValid ? savedOrder : [...DEFAULT_PANEL_ORDER];
  } catch {
    return [...DEFAULT_PANEL_ORDER];
  }
}

function FeatureFallback() {
  return (
    <div className="feature-loading" role="status">
      <span />
      <strong>正在载入模块</strong>
      <small>首屏已就绪，功能模块正在按需加载</small>
    </div>
  );
}

export default function App() {
  const { locale, setLocale } = useI18n();
  const [rawData, setData] = useState(null);
  const [studyData, setStudyData] = useState(null);
  const [estimateError, setEstimateError] = useState('');
  const [estimateReload, setEstimateReload] = useState(0);
  const [combinedEstimate, setCombinedEstimate] = useState(null);
  const combinedProfile = getTrainingProfile(rawData?.user, studyData || {});
  const combinedEnabled = combinedProfile?.ratingMode === 'combined' || combinedProfile?.displayRatingMode === 'combined';
  const data = useMemo(() => selectRatingView(rawData, studyData, null, combinedEstimate), [rawData, studyData, combinedEstimate]);
  useEffect(() => {
    let alive = true, timer;
    setCombinedEstimate(null);
    if (!combinedEnabled || !rawData?.handle || rawData.isDemo || !window.cfBridge?.getCombinedRating) return;
    const receive = value => {
      if (alive && normalizeHandle(value?.handle) === normalizeHandle(rawData.handle)) setCombinedEstimate(current => JSON.stringify(current) === JSON.stringify(value) ? current : value);
    };
    const unsubscribe = window.cfBridge.onCombinedRatingChanged?.(receive);
    async function poll() {
      try {
        const value = await window.cfBridge.getCombinedRating();
        if (alive && normalizeHandle(value?.handle) === normalizeHandle(rawData.handle)) setCombinedEstimate(current => JSON.stringify(current) === JSON.stringify(value) ? current : value);
      } catch (error) {
        if (alive) setCombinedEstimate(current => ({ ...current, handle: rawData.handle, discoveryError: error.message, status: 'partial' }));
      }
      if (alive) timer = setTimeout(poll, 15000);
    }
    void poll();
    return () => { alive = false; clearTimeout(timer); unsubscribe?.(); };
  }, [combinedEnabled, rawData?.handle, rawData?.syncedAt, rawData?.isDemo, estimateReload]);
  const [dataStatus, setDataStatus] = useState(null);
  const [handle, setHandle] = useState("tourist");
  const [favorites, setFavorites] = useState(() => new Set());
  const [planItems, setPlanItems] = useState([]);
  const [templateCompletions, setTemplateCompletions] = useState({});
  const [selectedProblemListId, setSelectedProblemListId] = useState("");
  const applyPlanQueue = useCallback((queue) => {
    setPlanItems(Array.isArray(queue?.items) ? queue.items : []);
    setTemplateCompletions(queue?.templateCompletions || {});
  }, []);

  useEffect(() => {
    const protectTemplateDrafts = (event) => {
      if (!templateUnsavedRef.current.dirty) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", protectTemplateDrafts);
    return () => window.removeEventListener("beforeunload", protectTemplateDrafts);
  }, []);
  const [selectedTag, setSelectedTag] = useState("all");
  const [ratingRange, setRatingRange] = useState(DEFAULT_RATING_RANGE);
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("ratingAsc");
  const [page, setPage] = useState(1);
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState(null);
  const [activeNav, setActiveNav] = useState(() =>
    contestDiffMockEnabled() ? "contests" : "library",
  );
  const [templateUnsavedInfo, setTemplateUnsavedInfo] = useState({ dirty: false, kind: "" });
  const templateUnsavedRef = useRef({ dirty: false, kind: "" });
  const [pendingTemplateNavigation, setPendingTemplateNavigation] = useState(null);
  const reportTemplateUnsavedChanges = useCallback((dirty, message = "") => {
    const info = {
      dirty: Boolean(dirty),
      kind: dirty && message === "题意有未保存修改" ? "summary" : dirty ? "manager" : "",
    };
    templateUnsavedRef.current = info;
    setTemplateUnsavedInfo(info);
  }, []);
  const [panelOrder, setPanelOrder] = useState(loadPanelOrder);
  const [layoutResetVersion, setLayoutResetVersion] = useState(0);
  const [noteProblem, setNoteProblem] = useState(null);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [appearancePreview, setAppearancePreview] = useState(null);
  const [immersive, setImmersive] = useState(false);
  const [customWallpaper, setCustomWallpaper] = useState(null);
  const [localWallpaperLibrary, setLocalWallpaperLibrary] = useState(() => ({
    wallpapers: [],
    counts: {},
    defaultWallpaperId: "",
    rejectedWallpaperIds: [],
  }));
  const availableWallpapers = useMemo(
    () => [...BUILT_IN_WALLPAPERS, ...(localWallpaperLibrary.wallpapers || [])],
    [localWallpaperLibrary.wallpapers],
  );
  const wallpaperById = useMemo(
    () => new Map(availableWallpapers.map((wallpaper) => [wallpaper.id, wallpaper])),
    [availableWallpapers],
  );
  const syncingRef = useRef(false);
  const lastAutoAttemptRef = useRef(0);
  const studyDataRef = useRef(null);
  const studySaveVersionRef = useRef(0);
  const deferredSearch = useDeferredValue(search.trim().toLowerCase());
  const deferredRatingRange = useDeferredValue(ratingRange);
  const showToast = useCallback((type, message) => setToast({ type, message }), []);

  useEffect(() => {
    let alive = true;
    let secondaryIdleId = null;
    const loadSecondaryData = () => {
      Promise.all([
        getDataCenterStatus().catch(() => null),
        loadCustomWallpaper().catch(() => null),
        loadLocalWallpaperLibrary().catch(() => null),
      ]).then(([initialStatus, initialWallpaper, initialLibrary]) => {
        if (!alive) return;
        setDataStatus(initialStatus);
        setCustomWallpaper(initialWallpaper);
        if (initialLibrary) setLocalWallpaperLibrary(initialLibrary);
      });
    };
    const scheduleSecondaryData = () => {
      secondaryIdleId = typeof window.requestIdleCallback === "function"
        ? window.requestIdleCallback(loadSecondaryData, { timeout: 600 })
        : window.setTimeout(loadSecondaryData, 180);
    };
    Promise.all([
      loadInitialData(),
      loadFavorites(),
      loadStudyData(),
      Promise.resolve().then(() => getStudyPlan()).catch(() => ({ items: [] })),
    ]).then(([initialData, initialFavorites, initialStudy, initialPlan]) => {
      if (!alive) return;
      setData(initialData);
      setHandle(initialData.handle || initialData.user?.handle || "");
      setFavorites(new Set(initialFavorites));
      applyPlanQueue(initialPlan);
      setStudyData(initialStudy);
      setLocale(initialStudy.settings?.language || "zh-CN");
      scheduleSecondaryData();
    });
    return () => {
      alive = false;
      if (secondaryIdleId === null) return;
      if (typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(secondaryIdleId);
      } else {
        window.clearTimeout(secondaryIdleId);
      }
    };
  }, []);

  useEffect(() => {
    if (!window.cfBridge?.onStudyPlanChanged) return undefined;
    return onStudyPlanChanged(applyPlanQueue);
  }, []);

  useEffect(() => {
    studyDataRef.current = studyData;
  }, [studyData]);

  useEffect(() => {
    const rejectedIds = localWallpaperLibrary.rejectedWallpaperIds || [];
    if (!studyData || !rejectedIds.length) return;
    const settings = studyData.settings || {};
    const selectedId = settings.usePageWallpapers
      ? settings.pageWallpapers?.[activeNav] || settings.wallpaperId
      : settings.wallpaperId;
    if (!rejectedIds.includes(selectedId)) return;
    const fallbackId = localWallpaperLibrary.defaultWallpaperId || DEFAULT_WALLPAPER_ID;
    const nextSettings = settings.usePageWallpapers
      ? {
        ...settings,
        pageWallpapers: { ...(settings.pageWallpapers || {}), [activeNav]: fallbackId },
      }
      : { ...settings, wallpaperId: fallbackId };
    persistStudy({ ...studyData, settings: nextSettings });
    showToast("info", "已自动避开一张不完整的大厅素材");
  }, [
    activeNav,
    localWallpaperLibrary.defaultWallpaperId,
    localWallpaperLibrary.rejectedWallpaperIds,
    showToast,
    studyData,
  ]);

  useEffect(() => {
    function onKeyDown(event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        document.querySelector("[data-command-search]")?.focus();
      }
      if (event.key === "Escape") {
        setNoteProblem(null);
        setImmersive(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timeout = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  useEffect(() => {
    localStorage.setItem(PANEL_LAYOUT_KEY, JSON.stringify(panelOrder));
  }, [panelOrder]);

  useEffect(() => {
    if (
      !data ||
      !studyData?.settings?.autoSync ||
      data.isDemo ||
      !handle ||
      !data.syncedAt
    ) {
      return undefined;
    }

    const intervalMs = (studyData.settings.autoSyncMinutes || 30) * 60 * 1000;
    function maybeAutoSync() {
      if (!navigator.onLine || document.visibilityState === "hidden" || syncingRef.current) return;
      const lastSyncAt = new Date(data.syncedAt).getTime() || 0;
      const lastReference = Math.max(lastSyncAt, lastAutoAttemptRef.current);
      if (Date.now() - lastReference < intervalMs) return;
      lastAutoAttemptRef.current = Date.now();
      handleSync({ automatic: true });
    }

    const startupCheck = window.setTimeout(maybeAutoSync, 6000);
    const interval = window.setInterval(maybeAutoSync, 60000);
    window.addEventListener("online", maybeAutoSync);
    document.addEventListener("visibilitychange", maybeAutoSync);
    return () => {
      window.clearTimeout(startupCheck);
      window.clearInterval(interval);
      window.removeEventListener("online", maybeAutoSync);
      document.removeEventListener("visibilitychange", maybeAutoSync);
    };
  }, [
    data?.isDemo,
    data?.syncedAt,
    handle,
    studyData?.settings?.autoSync,
    studyData?.settings?.autoSyncMinutes,
  ]);

  useEffect(() => {
    const settings = studyData?.settings;
    const minutes = Number(settings?.wallpaperAutoRotateMinutes || 0);
    if (
      !studyData ||
      minutes <= 0 ||
      settings.wallpaperLocked ||
      !settings.wallpaperEnabled
    ) {
      return undefined;
    }

    const interval = window.setInterval(() => {
      if (document.visibilityState === "hidden") return;
      const currentStudy = studyDataRef.current;
      if (!currentStudy) return;
      const nextSettings = applyRotatedWallpaper(currentStudy.settings, activeNav, availableWallpapers);
      if (nextSettings === currentStudy.settings) return;
      persistStudy({ ...currentStudy, settings: nextSettings });
    }, minutes * 60 * 1000);
    return () => window.clearInterval(interval);
  }, [
    activeNav,
    studyData?.settings?.wallpaperAutoRotateMinutes,
    studyData?.settings?.wallpaperEnabled,
    studyData?.settings?.wallpaperLocked,
    availableWallpapers,
  ]);

  const problems = data?.problems || [];
  const problemLists = studyData?.problemLists || [];
  const selectedProblemList = problemLists.find((item) => item.id === selectedProblemListId);
  const selectedProblemListKeys = useMemo(
    () => selectedProblemList ? new Set(selectedProblemList.problemKeys) : null,
    [selectedProblemList],
  );
  const submissions = data?.submissions || [];
  const submissionMap = useMemo(() => buildSubmissionMap(submissions), [submissions]);
  const tagCounts = useMemo(() => buildTagCounts(problems), [problems]);
  const overview = useMemo(
    () => getOverview(problems, submissions, submissionMap),
    [problems, submissions, submissionMap],
  );
  const recentActivity = useMemo(
    () => getRecentActivity(problems, submissions),
    [problems, submissions],
  );

  const filteredProblems = useMemo(() => {
    const [minimum, maximum] = deferredRatingRange;
    const isFullRatingRange = minimum === 800 && maximum === 3500;
    const result = [];
    for (const problem of problems) {
      const key = problemKey(problem);
      if (selectedProblemListKeys && !selectedProblemListKeys.has(key)) continue;
      const stats = submissionMap.get(key);
      const solved = Boolean(stats?.accepted);
      const rating = problem.rating;
      if (selectedTag !== "all" && !(problem.tags || []).some((tag) => normalizeTag(tag) === selectedTag)) continue;
      if (rating && (rating < minimum || rating > maximum)) continue;
      if (!rating && !isFullRatingRange) continue;
      if (statusFilter === "solved" && !solved) continue;
      if (statusFilter === "unsolved" && solved) continue;
      if (statusFilter === "favorite" && !favorites.has(key)) continue;
      if (deferredSearch) {
        const haystack = `${problem.contestId}${problem.index} ${problem.name} ${(problem.tags || []).join(" ")}`.toLowerCase();
        if (!haystack.includes(deferredSearch)) continue;
      }
      result.push(problem);
    }
    result.sort((a, b) => {
      if (sort === "ratingDesc") return (b.rating || 0) - (a.rating || 0);
      if (sort === "newest") return (b.contestId || 0) - (a.contestId || 0);
      if (sort === "mostSolved") {
        return (submissionMap.get(problemKey(b))?.accepted || 0) - (submissionMap.get(problemKey(a))?.accepted || 0);
      }
      return (a.rating || 0) - (b.rating || 0) || (b.contestId || 0) - (a.contestId || 0);
    });
    return result;
  }, [
    problems,
    selectedProblemListKeys,
    selectedTag,
    deferredRatingRange,
    statusFilter,
    favorites,
    deferredSearch,
    sort,
    submissionMap,
  ]);

  const totalPages = Math.ceil(filteredProblems.length / PAGE_SIZE);
  const safePage = Math.min(Math.max(1, page), Math.max(1, totalPages));
  const visibleProblems = filteredProblems.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  function resetPage(update) {
    startTransition(() => {
      update();
      setPage(1);
    });
  }

  async function refreshStatus() {
    const next = await getDataCenterStatus();
    setDataStatus(next);
    return next;
  }

  async function handleSync(options = {}) {
    const automatic = options?.automatic === true;
    if (syncingRef.current) return;
    syncingRef.current = true;
    setSyncing(true);
    try {
      const next = await syncCodeforces(handle);
      setData(next);
      setHandle(next.user?.handle || handle);
      await refreshStatus().catch(() => undefined);
      const added = next.syncMeta?.newSubmissions;
      setToast({
        type: "success",
        message:
          added === undefined
            ? `${automatic ? "自动" : ""}同步完成：${next.user?.handle}`
            : `${automatic ? "自动" : ""}${next.syncMeta?.incremental ? "增量" : "完整"}同步完成，新增 ${added} 条提交`,
      });
    } catch (error) {
      setToast({
        type: "error",
        message: automatic
          ? `自动同步失败：${error.message || "稍后会按设定间隔重试"}`
          : error.message || "同步失败，请稍后再试",
      });
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }

  function toggleFavorite(key) {
    setFavorites((current) => {
      const next = new Set(current);
      next.has(key) ? next.delete(key) : next.add(key);
      saveFavorites([...next]);
      return next;
    });
  }

  async function addProblemToPlan(key, type = "codeforces") {
    try {
      const result = await (type === "template" ? addStudyPlanTemplate(key) : addStudyPlanProblem(key));
      applyPlanQueue(result);
      setToast({
        type: result?.added || result?.revived ? "success" : "info",
        message: result?.revived
          ? "已重新加入计划题单"
          : result?.added
            ? "已加入计划题单"
            : "这道题已经在计划题单中",
      });
      return result;
    } catch (error) {
      setToast({ type: "error", message: error.message || "加入计划题单失败" });
      return null;
    }
  }

  async function togglePlanItem(item) {
    try {
      const nextStatus = item.status === "done" ? "pending" : "done";
      const result = await setStudyPlanStatus(item.id, nextStatus);
      applyPlanQueue(result);
      const label = item.type === "template" ? item.name : item.problemKey;
      setToast({ type: "success", message: nextStatus === "done" ? `已完成 ${label}` : `已恢复 ${label}` });
      return result;
    } catch (error) {
      setToast({ type: "error", message: error.message || "更新计划状态失败" });
      return null;
    }
  }

  async function removePlanItem(item) {
    try {
      const result = await removeStudyPlanItem(item.id);
      applyPlanQueue(result);
      setToast({ type: "success", message: `已从计划题单删除 ${item.type === "template" ? item.name : item.problemKey}` });
      return result;
    } catch (error) {
      setToast({ type: "error", message: error.message || "删除计划题失败" });
      return null;
    }
  }

  async function reorderPlanItems(itemIds) {
    try {
      const result = await reorderStudyPlan(itemIds);
      applyPlanQueue(result);
      return result;
    } catch (error) {
      setToast({ type: "error", message: error.message || "计划题单排序失败" });
      return null;
    }
  }

  function navigate(target) {
    const nextTarget = target === "favorites" || target === "agent" ? "library" : target;
    if (
      activeNav === "templates" &&
      nextTarget !== "templates" &&
      templateUnsavedRef.current.dirty
    ) {
      setPendingTemplateNavigation(nextTarget);
      return;
    }
    const appearanceSettings = studyData?.settings;
    if (
      appearanceSettings?.randomWallpaperOnPageChange &&
      !appearanceSettings?.wallpaperLocked
    ) {
      const nextSettings = applyRotatedWallpaper(appearanceSettings, nextTarget, availableWallpapers);
      if (nextSettings !== appearanceSettings) {
        persistStudy({ ...studyData, settings: nextSettings });
      }
    }
    setActiveNav(nextTarget);
    if (target === "favorites") {
      resetPage(() => setStatusFilter("favorite"));
    } else if (nextTarget === "library") {
      resetPage(() => setStatusFilter("all"));
    }
  }

  function discardTemplateNavigation() {
    const target = pendingTemplateNavigation;
    if (!target) return;
    templateUnsavedRef.current = { dirty: false, kind: "" };
    setTemplateUnsavedInfo({ dirty: false, kind: "" });
    setPendingTemplateNavigation(null);
    navigate(target);
  }

  async function persistStudy(next, message) {
    const version = ++studySaveVersionRef.current;
    setStudyData(next);
    try {
      const saved = await saveStudyData(next);
      if (version === studySaveVersionRef.current) setStudyData(saved);
      if (message) setToast({ type: "success", message });
      if (activeNav === "data") await refreshStatus().catch(() => undefined);
      return saved;
    } catch (error) {
      // Do not leave an optimistic queue entry visible as if it was saved.
      const restored = await loadStudyData().catch(() => null);
      if (restored && version === studySaveVersionRef.current) setStudyData(restored);
      setToast({ type: "error", message: error.message || "学习记录保存失败" });
      return null;
    }
  }

  async function persistProblemLists(lists) {
    try {
      const saved = await saveProblemLists(lists);
      setStudyData(saved);
      return saved;
    } catch (error) {
      showToast("error", error.message || "题单保存失败，请重试");
      return null;
    }
  }

  function previewAppearance(patch) {
    if (patch.language) setLocale(patch.language);
    // Preview must not leak into background sync or unrelated study saves.
    setAppearancePreview((current) => ({ ...current, ...patch }));
  }

  function saveAppearance(settings) {
    persistStudy(
      { ...studyData, settings: { ...studyData.settings, ...settings } },
      "外观设置已保存",
    );
  }

  async function handleChooseCustomWallpaper() {
    try {
      const result = await chooseCustomWallpaper();
      if (!result?.canceled && (result?.dataUrl || result?.url)) {
        setCustomWallpaper(result);
      }
      return result;
    } catch (error) {
      setToast({ type: "error", message: error.message || "背景图片读取失败" });
      return { canceled: true };
    }
  }

  async function handleClearCustomWallpaper() {
    try {
      const result = await clearCustomWallpaper();
      setCustomWallpaper(null);
      return result;
    } catch (error) {
      setToast({ type: "error", message: error.message || "无法恢复默认背景" });
      return { cleared: false };
    }
  }

  const handleCustomWallpaperMetadata = useCallback(async (metadata) => {
    try {
      const updated = await updateCustomWallpaperMetadata(metadata);
      if (updated) setCustomWallpaper(updated);
    } catch {
      // Playback must continue even when optional metadata persistence fails.
    }
  }, []);

  async function saveProblemNote(key, note) {
    try {
      const saved = await saveProblemNoteData(key, note);
      setStudyData(saved);
      setToast({ type: "success", message: "复盘笔记已保存" });
      setNoteProblem(null);
    } catch (error) {
      setToast({ type: "error", message: error.message || "复盘笔记保存失败" });
    }
  }

  async function handleExport() {
    try {
      const result = await exportAllData(rawData, favorites, studyData);
      if (!result?.canceled) {
        setToast({ type: "success", message: result.path ? `备份已导出到 ${result.path}` : "备份已导出" });
        await refreshStatus().catch(() => undefined);
      }
    } catch (error) {
      setToast({ type: "error", message: error.message || "导出失败" });
    }
  }

  async function handleImport() {
    try {
      const result = await importAllData();
      if (result?.canceled) return;
      setData(result.cache);
      setHandle(result.cache.handle || result.cache.user?.handle || "");
      setFavorites(new Set(result.favorites));
      applyPlanQueue(result.studyPlan);
      setStudyData(result.study);
      setLocale(result.study.settings?.language || "zh-CN");
      await refreshStatus().catch(() => undefined);
      setToast({ type: "success", message: "数据已安全导入，导入前快照也已保留" });
    } catch (error) {
      setToast({ type: "error", message: error.message || "导入失败" });
    }
  }

  function optimizePanelLayout() {
    setPanelOrder([...DEFAULT_PANEL_ORDER]);
    setLayoutResetVersion((value) => value + 1);
    setToast({ type: "success", message: "已恢复推荐布局" });
  }

  if (!data || !studyData) {
    return (
      <div className="loading-screen">
        <div className="loading-mark">&lt;/&gt;</div>
        <strong>正在载入 CF Compass</strong>
        <span>准备你的专属训练系统</span>
      </div>
    );
  }

  const isWorkbench = activeNav === "library";
  const isReviewLibrary = activeNav === "review";
  const plannedKeys = new Set(planItems.map((item) => item.problemKey));
  const hasGlobalStats = isWorkbench || isReviewLibrary;
  const [title, subtitle] = pageMeta[activeNav] || pageMeta.library;
  const appearance = { ...studyData.settings, ...appearancePreview };
  const activeWallpaperId = appearance.usePageWallpapers
    ? appearance.pageWallpapers?.[activeNav] || appearance.wallpaperId
    : appearance.wallpaperId;
  const builtInWallpaper = wallpaperById.get(activeWallpaperId);
  const activeWallpaper = activeWallpaperId === "custom" ? customWallpaper : builtInWallpaper;
  const wallpaperUrl = activeWallpaper?.dataUrl || activeWallpaper?.url;
  const wallpaperFit = ["smart", "cover", "contain"].includes(appearance.wallpaperFit)
    ? appearance.wallpaperFit
    : "smart";
  const appStyle = {
    "--titlebar-color": /^#[0-9a-f]{6}$/i.test(appearance.titlebarColor || "") ? appearance.titlebarColor : undefined,
    "--titlebar-text": /^#[0-9a-f]{6}$/i.test(appearance.titlebarColor || "") &&
      (0.299 * parseInt(appearance.titlebarColor.slice(1, 3), 16) + 0.587 * parseInt(appearance.titlebarColor.slice(3, 5), 16) + 0.114 * parseInt(appearance.titlebarColor.slice(5, 7), 16)) > 150 ? '#142231' : '#eef6ff',
    "--wallpaper-opacity": (appearance.wallpaperOpacity ?? 92) / 100,
    "--wallpaper-backdrop-opacity": ((appearance.wallpaperOpacity ?? 92) / 100) * 0.9,
    "--wallpaper-blur": `${Math.max(0, (100 - (appearance.wallpaperClarity ?? 100)) * 0.14)}px`,
    "--wallpaper-brightness": `${appearance.wallpaperBrightness ?? 100}%`,
    "--wallpaper-scale": (appearance.wallpaperScale ?? 100) / 100,
    "--wallpaper-position": appearance.wallpaperPosition || "center center",
    "--panel-opacity": (appearance.panelOpacity ?? 72) / 100,
    "--panel-blur": `${appearance.panelBlur ?? 12}px`,
    "--panel-shadow": (appearance.panelShadow ?? 30) / 100,
    "--wallpaper-shade": (appearance.wallpaperShade ?? 15) / 100,
  };
  const handleWallpaperError = (event) => {
    const previewUrl = activeWallpaper?.previewUrl;
    if (previewUrl && !event.currentTarget.src.endsWith(previewUrl.replace("./", ""))) {
      event.currentTarget.src = previewUrl;
    }
  };

  return (
    <div
      className={`app-shell academy-theme accent-${appearance.accentTheme || "sky"} ${
        appearance.reduceMotion ? "reduce-motion" : ""
      } ${immersive ? "is-immersive" : ""} wallpaper-fit-${wallpaperFit} density-${appearance.interfaceDensity || "comfortable"}`}
      style={appStyle}
    >
      <WallpaperStage
        enabled={appearance.wallpaperEnabled && Boolean(wallpaperUrl)}
        wallpaper={activeWallpaper}
        reduceMotion={appearance.reduceMotion}
        pauseWhenUnfocused={appearance.pauseWallpaperWhenUnfocused !== false}
        playbackRate={appearance.wallpaperVideoPlaybackRate || 100}
        onError={handleWallpaperError}
        onMetadata={activeWallpaperId === "custom" ? handleCustomWallpaperMetadata : undefined}
      />
      <div className="academy-grid" aria-hidden="true" />
      <TitleBar />
      <AppRail
        active={activeNav}
        onNavigate={navigate}
        appearanceOpen={appearanceOpen}
        onOpenAppearance={() => setAppearanceOpen(true)}
      />
      <div className={`app-content ${hasGlobalStats ? "" : "app-content--feature"}`}>
        <TopBar
          handle={handle}
          rating={data.user?.rating}
          onHandleChange={setHandle}
          onSync={handleSync}
          syncing={syncing}
          syncedAt={data.syncedAt}
          isDemo={data.isDemo}
          onOptimizeLayout={optimizePanelLayout}
          showLayoutButton={isWorkbench}
          title={title}
          subtitle={subtitle}
          immersive={immersive}
          onToggleImmersive={() => setImmersive(true)}
        />
        <Suspense fallback={<FeatureFallback />}>
          {isReviewLibrary ? (
          <ReviewStatsStrip overview={overview} latestAcceptedAt={recentActivity[0]?.timestamp} />
        ) : isWorkbench ? (
          <StatsStrip overview={overview} isDemo={data.isDemo} />
        ) : null}

        {isReviewLibrary ? (
          <ReviewLibrary
            problems={problems}
            submissionMap={submissionMap}
            favorites={favorites}
            user={data.user}
            studyData={studyData}
            onToggleFavorite={toggleFavorite}
            onOpenNote={setNoteProblem}
            plannedKeys={plannedKeys}
            onAddToPlan={addProblemToPlan}
          />
        ) : activeNav === "today" ? (
          <TodayTraining
            data={data}
            submissionMap={submissionMap}
            studyData={studyData}
            onStudyChange={persistStudy}
            onOpenNote={setNoteProblem}
            plannedKeys={plannedKeys}
            onAddToPlan={addProblemToPlan}
          />
        ) : activeNav === "custom-training" ? (
          <CustomTraining
            data={rawData}
            submissionMap={submissionMap}
            favorites={favorites}
            planItems={planItems}
            onOpenNote={setNoteProblem}
            onAddToPlan={addProblemToPlan}
            onToast={showToast}
          />
        ) : activeNav === "plan" ? (
          <StudyPlan
            items={planItems}
            templateCompletions={templateCompletions}
            onToggleStatus={togglePlanItem}
            onRemove={removePlanItem}
            onReorder={reorderPlanItems}
            onOpenNote={setNoteProblem}
            onOpenLibrary={() => navigate("library")}
            onOpenWindow={() => openStudyPlanWindow().catch((error) => setToast({ type: "error", message: error.message || "待做题单窗口打开失败" }))}
            onOpenTimerWindow={() => openStudyTimerWindow().catch((error) => setToast({ type: "error", message: error.message || "计时表窗口打开失败" }))}
          />
        ) : activeNav === "contests" ? (
          <ContestReplayPage
            data={data}
            studyData={studyData}
            onStudyChange={persistStudy}
            onOpenNote={setNoteProblem}
            onToast={(type, message) => setToast({ type, message })}
            plannedKeys={plannedKeys}
            onAddToPlan={addProblemToPlan}
            favorites={favorites}
            onToggleFavorite={toggleFavorite}
          />
        ) : activeNav === "contest-center" ? (
          <ContestCenterPage
            data={data}
            studyData={studyData}
            onStudyChange={persistStudy}
            onToast={showToast}
            plannedKeys={plannedKeys}
            onAddToPlan={addProblemToPlan}
            onOpenNote={setNoteProblem}
          />
        ) : activeNav === "templates" ? (
          <TemplateLibrary
            onToast={showToast}
            templatePlanItems={planItems.filter((item) => item.type === "template")}
            templateCompletions={templateCompletions}
            onAddToPlan={(filePath) => addProblemToPlan(filePath, "template")}
            onUnsavedChangesChange={reportTemplateUnsavedChanges}
          />
        ) : activeNav === "analytics" ? (
          <TrainingAnalytics data={data} />
        ) : activeNav === "data" ? (
          <DataCenter
            status={dataStatus}
            studyData={studyData}
            syncing={syncing}
            onSync={handleSync}
            onExport={handleExport}
            onImport={handleImport}
            onOpenBackups={() => openBackupFolder().catch((error) => setToast({ type: "error", message: error.message }))}
            onToast={showToast}
            onSettingsChange={(patch) =>
              persistStudy(
                { ...studyData, settings: { ...studyData.settings, ...patch } },
                "数据设置已保存",
              )
            }
          />
        ) : (
          <WorkbenchLayout
            order={panelOrder}
            resetVersion={layoutResetVersion}
            panels={{
              taxonomy: (
                <Taxonomy
                  tagCounts={tagCounts}
                  selectedTag={selectedTag}
                  onSelectTag={(tag) => resetPage(() => setSelectedTag(tag))}
                  problemCount={problems.length}
                />
              ),
              problems: (
                <ProblemWorkspace
                  problems={visibleProblems}
                  allProblems={problems}
                  problemLists={problemLists}
                  selectedProblemListId={selectedProblemList?.id || ""}
                  onSelectProblemList={(id) => {
                    setSelectedProblemListId(id);
                    setSelectedTag("all");
                    setSearch("");
                    setStatusFilter("all");
                    setRatingRange(DEFAULT_RATING_RANGE);
                    setPage(1);
                  }}
                  onProblemListsChange={persistProblemLists}
                  totalFiltered={filteredProblems.length}
                  submissionMap={submissionMap}
                  favorites={favorites}
                  plannedKeys={plannedKeys}
                  onToggleFavorite={toggleFavorite}
                  onAddToPlan={addProblemToPlan}
                  onOpenNote={setNoteProblem}
                  search={search}
                  onSearchChange={(value) => { setSearch(value); setPage(1); }}
                  ratingRange={ratingRange}
                  onRatingRangeChange={(value) => {
                    setRatingRange(value);
                    setPage(1);
                  }}
                  statusFilter={statusFilter}
                  onStatusChange={(value) => resetPage(() => setStatusFilter(value))}
                  sort={sort}
                  onSortChange={(value) => resetPage(() => setSort(value))}
                  page={safePage}
                  totalPages={totalPages}
                  onPageChange={setPage}
                   selectedTagLabel={selectedProblemList?.name || (selectedTag === "all" ? "所有题目" : displayTag(selectedTag))}
                   showTags={studyData.settings.showProblemTags !== false}
                   onToggleTags={() =>
                     persistStudy(
                       {
                         ...studyData,
                         settings: {
                           ...studyData.settings,
                           showProblemTags: studyData.settings.showProblemTags === false,
                         },
                       },
                       studyData.settings.showProblemTags === false
                         ? "题目标签已显示"
                         : "题目标签已隐藏，Rating 保持显示",
                     )
                   }
                 />
              ),
              progress: (
                <ProgressPanel
                  ratingControl={<RatingModeControl
                    mode={getTrainingProfile(rawData.user, studyData).displayRatingMode}
                    officialRating={rawData.user?.rating} estimate={combinedEstimate} error={combinedEstimate?.discoveryError || estimateError}
                    onChange={async mode => {
                      const account = normalizeHandle(rawData.handle || rawData.user?.handle);
                      await persistStudy({ ...studyData, plan:null, trainingProfiles:{ ...studyData.trainingProfiles,
                        [account]:{...getTrainingProfile(rawData.user,studyData),displayRatingMode:mode} } });
                    }}
                    onRetry={async () => { try { setEstimateError(''); await window.cfBridge?.getCombinedRating(true); setEstimateReload(n=>n+1); } catch { setEstimateError('估分重试失败 / Retry failed'); } }}
                  />}
                  user={data.user}
                  ratingStanding={data.ratingStanding}
                   overview={overview}
                   submissions={submissions}
                   recentActivity={recentActivity}
                   plannedKeys={plannedKeys}
                   onAddToPlan={addProblemToPlan}
                   onOpenNote={setNoteProblem}
                />
              ),
            }}
          />
          )}
        </Suspense>
      </div>
      {noteProblem ? (
        <Suspense fallback={null}>
          <ProblemNoteDrawer
            problem={noteProblem}
            studyData={studyData}
            onClose={() => setNoteProblem(null)}
            onSave={saveProblemNote}
            plannedKeys={plannedKeys}
            onAddToPlan={addProblemToPlan}
          />
        </Suspense>
      ) : null}
      {appearanceOpen ? (
        <Suspense fallback={null}>
          <AppearanceDrawer
            settings={studyData.settings}
            customWallpaper={customWallpaper}
            wallpapers={availableWallpapers}
            wallpaperCounts={{ ...WALLPAPER_LIBRARY_COUNTS, ...(localWallpaperLibrary.counts || {}), total: availableWallpapers.length }}
            defaultWallpaperId={localWallpaperLibrary.defaultWallpaperId || DEFAULT_WALLPAPER_ID}
            onPreview={previewAppearance}
            onCommit={saveAppearance}
            onChooseCustom={handleChooseCustomWallpaper}
            onClearCustom={handleClearCustomWallpaper}
            activePage={activeNav}
            onClose={() => { setAppearanceOpen(false); setAppearancePreview(null); }}
          />
        </Suspense>
      ) : null}
      {pendingTemplateNavigation ? (
        <div className="template-summary-backdrop" role="presentation">
          <section
            className="template-summary-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="template-route-warning"
          >
            <header className="template-summary-dialog__header">
              <div>
                <span>模板库</span>
                <h2 id="template-route-warning">{templateUnsavedInfo.kind === "summary" ? "题意有未保存修改" : "模板有未保存修改"}</h2>
                <p>切换页面会丢弃当前草稿。</p>
              </div>
            </header>
            <footer className="template-summary-dialog__footer">
              <span>请先保存或继续编辑</span>
              <div>
                <button type="button" className="ghost-button" onClick={() => setPendingTemplateNavigation(null)}>继续编辑</button>
                <button type="button" className="template-manager__danger-button" onClick={discardTemplateNavigation}>离开并丢弃</button>
              </div>
            </footer>
          </section>
        </div>
      ) : null}
      {immersive ? (
        <button
          type="button"
          className="immersive-exit"
          onClick={() => setImmersive(false)}
          aria-label="退出沉浸模式"
        >
          返回终端
          <span>Esc</span>
        </button>
      ) : null}
      {toast ? (
        <div className={`toast toast--${toast.type}`} role="status">
          <span />
          {toast.message}
        </div>
      ) : null}
    </div>
  );
}
