import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const THEME_KEY = "study_buddy_theme";
const PROFILE_KEY = "study_buddy_profile";
const SETTINGS_KEY = "study_buddy_settings";
const LEGACY_GEMINI_KEY = "study_buddy_gemini_api_key";

const WELCOME_MESSAGE =
  "Hi! Select your Class, Medium, and Syllabus above, then ask a question or upload a photo of your homework. I will guide you step by step!";

const SUPABASE_SQL_SNIPPET = `-- Run in Supabase Dashboard -> SQL Editor
create extension if not exists pgcrypto;

create table if not exists public.student_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  student_class text not null default 'Class 9',
  medium text not null default 'English Medium',
  syllabus text not null default 'CBSE/NCERT',
  updated_at timestamptz not null default now()
);

alter table public.student_profiles enable row level security;
drop policy if exists "Students can view own profile" on public.student_profiles;
create policy "Students can view own profile" on public.student_profiles for select using (auth.uid() = user_id);
drop policy if exists "Students can insert own profile" on public.student_profiles;
create policy "Students can insert own profile" on public.student_profiles for insert with check (auth.uid() = user_id);
drop policy if exists "Students can update own profile" on public.student_profiles;
create policy "Students can update own profile" on public.student_profiles for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

create table if not exists public.study_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'model')),
  content text not null,
  has_image boolean not null default false,
  rating text check (rating in ('like', 'dislike')),
  student_class text,
  medium text,
  syllabus text,
  created_at timestamptz not null default now()
);

create index if not exists idx_study_messages_user_created on public.study_messages (user_id, created_at asc);
alter table public.study_messages enable row level security;
drop policy if exists "Students can view own study messages" on public.study_messages;
create policy "Students can view own study messages" on public.study_messages for select using (auth.uid() = user_id);
drop policy if exists "Students can insert own study messages" on public.study_messages;
create policy "Students can insert own study messages" on public.study_messages for insert with check (auth.uid() = user_id);
drop policy if exists "Students can update own study messages" on public.study_messages;
create policy "Students can update own study messages" on public.study_messages for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "Students can delete own study messages" on public.study_messages;
create policy "Students can delete own study messages" on public.study_messages for delete using (auth.uid() = user_id);`;

// DOM References
const themeSelect = document.getElementById("themeSelect");
const studentBadge = document.getElementById("studentBadge");
const openSettingsBtn = document.getElementById("openSettingsBtn");
const configStatusDot = document.getElementById("configStatusDot");
const logoutBtn = document.getElementById("logoutBtn");

const authSection = document.getElementById("authSection");
const loginTabBtn = document.getElementById("loginTabBtn");
const signupTabBtn = document.getElementById("signupTabBtn");
const authHeading = document.getElementById("authHeading");
const authSubtext = document.getElementById("authSubtext");
const supabaseNotice = document.getElementById("supabaseNotice");
const openSettingsFromAuthBtn = document.getElementById("openSettingsFromAuthBtn");
const authForm = document.getElementById("authForm");
const nameFieldGroup = document.getElementById("nameFieldGroup");
const authNameInput = document.getElementById("authNameInput");
const authEmailInput = document.getElementById("authEmailInput");
const authPasswordInput = document.getElementById("authPasswordInput");
const authFeedback = document.getElementById("authFeedback");
const authSubmitBtn = document.getElementById("authSubmitBtn");

const workspaceSection = document.getElementById("workspaceSection");
const classSelect = document.getElementById("classSelect");
const mediumSelect = document.getElementById("mediumSelect");
const syllabusSelect = document.getElementById("syllabusSelect");
const geminiNotice = document.getElementById("geminiNotice");
const openSettingsFromChatBtn = document.getElementById("openSettingsFromChatBtn");
const backendStatusLabel = document.getElementById("backendStatusLabel");
const toggleVideoPanelBtn = document.getElementById("toggleVideoPanelBtn");
const clearChatBtn = document.getElementById("clearChatBtn");

const videoPanel = document.getElementById("videoPanel");
const videoPanelTitle = document.getElementById("videoPanelTitle");
const videoSlideStatus = document.getElementById("videoSlideStatus");
const closeVideoPanelBtn = document.getElementById("closeVideoPanelBtn");
const videoCanvas = document.getElementById("videoCanvas");
const videoTimeline = document.getElementById("videoTimeline");
const videoProgressLabel = document.getElementById("videoProgressLabel");
const videoPlayPauseBtn = document.getElementById("videoPlayPauseBtn");
const videoReplayBtn = document.getElementById("videoReplayBtn");
const videoPrevSlideBtn = document.getElementById("videoPrevSlideBtn");
const videoNextSlideBtn = document.getElementById("videoNextSlideBtn");
const videoSpeedSelect = document.getElementById("videoSpeedSelect");
const videoVoiceBtn = document.getElementById("videoVoiceBtn");
const relatedLessonsBtn = document.getElementById("relatedLessonsBtn");
const relatedLessonsSection = document.getElementById("relatedLessonsSection");
const relatedLessonsStatus = document.getElementById("relatedLessonsStatus");
const relatedLessonsList = document.getElementById("relatedLessonsList");

const chatBox = document.getElementById("chatBox");
const imagePreviewBar = document.getElementById("imagePreviewBar");
const imagePreviewThumb = document.getElementById("imagePreviewThumb");
const imagePreviewName = document.getElementById("imagePreviewName");
const clearImgBtn = document.getElementById("clearImgBtn");
const imageInput = document.getElementById("imageInput");
const promptInput = document.getElementById("promptInput");
const sendBtn = document.getElementById("sendBtn");

const settingsModal = document.getElementById("settingsModal");
const settingsForm = document.getElementById("settingsForm");
const geminiKeyInput = document.getElementById("geminiKeyInput");
const supabaseUrlInput = document.getElementById("supabaseUrlInput");
const supabaseKeyInput = document.getElementById("supabaseKeyInput");
const geminiServerTag = document.getElementById("geminiServerTag");
const supabaseServerTag = document.getElementById("supabaseServerTag");
const supabaseSqlSnippet = document.getElementById("supabaseSqlSnippet");
const copySqlBtn = document.getElementById("copySqlBtn");
const settingsFeedback = document.getElementById("settingsFeedback");
const closeSettingsBtn = document.getElementById("closeSettingsBtn");
const closeSettingsXBtn = document.getElementById("closeSettingsXBtn");

// Application State
let localOverrides = loadLocalOverrides();
let serverConfig = {
  supabaseUrl: "",
  supabaseAnonKey: "",
  geminiConfigured: false,
  supabaseConfigured: false,
};
let supabaseClient = null;
let authSubscription = null;
let currentSession = null;
let currentUser = null;
let authMode = "login";
let attachedImage = null;
let chatTurns = []; // Array of { userParts: Array, modelText: string | null, modelMessageId: string | null }
let activeSessionEpoch = 0;

function loadLocalOverrides() {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
    const legacyKey = localStorage.getItem(LEGACY_GEMINI_KEY) || "";
    return {
      geminiKey: (raw?.geminiKey || legacyKey || "").trim(),
      supabaseUrl: (raw?.supabaseUrl || "").trim(),
      supabaseKey: (raw?.supabaseKey || "").trim(),
    };
  } catch {
    return { geminiKey: "", supabaseUrl: "", supabaseKey: "" };
  }
}

function saveLocalOverrides(next) {
  localOverrides = {
    geminiKey: next.geminiKey.trim(),
    supabaseUrl: next.supabaseUrl.trim(),
    supabaseKey: next.supabaseKey.trim(),
  };
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(localOverrides));
}

function getEffectiveSupabaseConfig() {
  if (serverConfig.supabaseUrl && serverConfig.supabaseAnonKey) {
    return {
      url: serverConfig.supabaseUrl,
      anonKey: serverConfig.supabaseAnonKey,
      fromServer: true,
    };
  }
  return {
    url: localOverrides.supabaseUrl,
    anonKey: localOverrides.supabaseKey,
    fromServer: false,
  };
}

function hasEffectiveGemini() {
  return Boolean(serverConfig.geminiConfigured || localOverrides.geminiKey);
}

// Theme Handling
function initTheme() {
  const savedTheme = localStorage.getItem(THEME_KEY) || "light";
  const validTheme = ["light", "paper", "dark"].includes(savedTheme) ? savedTheme : "light";
  document.body.dataset.theme = validTheme;
  themeSelect.value = validTheme;
}

themeSelect.addEventListener("change", () => {
  const chosen = themeSelect.value;
  document.body.dataset.theme = chosen;
  localStorage.setItem(THEME_KEY, chosen);
  if (!videoPanel.classList.contains("hidden")) {
    drawCurrentVideoFrame();
  }
});

// Backend API Helper
async function apiFetch(url, options = {}) {
  const headers = new Headers(options.headers || {});
  if (!headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }

  const token = currentSession?.access_token;
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  if (!serverConfig.geminiConfigured && localOverrides.geminiKey) {
    headers.set("x-gemini-api-key", localOverrides.geminiKey);
  }
  if (!serverConfig.supabaseConfigured && localOverrides.supabaseUrl && localOverrides.supabaseKey) {
    headers.set("x-supabase-url", localOverrides.supabaseUrl);
    headers.set("x-supabase-key", localOverrides.supabaseKey);
  }

  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

// Config & Supabase Initialization
async function fetchServerConfig() {
  try {
    const data = await apiFetch("/api/config", { method: "GET" });
    serverConfig = {
      supabaseUrl: (data.supabaseUrl || "").trim(),
      supabaseAnonKey: (data.supabaseAnonKey || "").trim(),
      geminiConfigured: Boolean(data.geminiConfigured),
      supabaseConfigured: Boolean(data.supabaseConfigured),
    };
  } catch {
    serverConfig = {
      supabaseUrl: "",
      supabaseAnonKey: "",
      geminiConfigured: false,
      supabaseConfigured: false,
    };
  }
}

function updateConfigIndicators() {
  const supa = getEffectiveSupabaseConfig();
  const hasSupabase = Boolean(supa.url && supa.anonKey);
  const hasGemini = hasEffectiveGemini();

  configStatusDot.classList.remove("ready", "partial");
  if (hasGemini && hasSupabase) {
    configStatusDot.classList.add("ready");
  } else if (hasGemini || hasSupabase) {
    configStatusDot.classList.add("partial");
  }

  supabaseNotice.classList.toggle("hidden", hasSupabase);
  geminiNotice.classList.toggle("hidden", hasGemini);
  geminiServerTag.classList.toggle("hidden", !serverConfig.geminiConfigured);
  supabaseServerTag.classList.toggle("hidden", !serverConfig.supabaseConfigured);
}

async function initSupabaseClient() {
  if (authSubscription) {
    authSubscription.unsubscribe();
    authSubscription = null;
  }

  const supa = getEffectiveSupabaseConfig();
  if (!supa.url || !supa.anonKey) {
    supabaseClient = null;
    await applyAuthSession(null);
    return;
  }

  try {
    supabaseClient = createClient(supa.url, supa.anonKey);

    const { data: listenerData } = supabaseClient.auth.onAuthStateChange((_event, session) => {
      applyAuthSession(session);
    });
    authSubscription = listenerData?.subscription || null;

    const { data, error } = await supabaseClient.auth.getSession();
    if (error) {
      showFeedback(authFeedback, error.message, "error");
      await applyAuthSession(null);
      return;
    }
    await applyAuthSession(data.session);
  } catch (err) {
    supabaseClient = null;
    await applyAuthSession(null);
    showFeedback(authFeedback, `Supabase setup error: ${err.message}`, "error");
  }
}

// Profile Sync (localStorage + Supabase DB when schema is present)
function loadLocalProfile() {
  try {
    const saved = JSON.parse(localStorage.getItem(PROFILE_KEY) || "null");
    if (saved) {
      if (saved.studentClass) classSelect.value = saved.studentClass;
      if (saved.medium) mediumSelect.value = saved.medium;
      if (saved.syllabus) syllabusSelect.value = saved.syllabus;
    }
  } catch {
    // Ignore malformed localStorage profile
  }
}

function saveLocalProfile() {
  localStorage.setItem(
    PROFILE_KEY,
    JSON.stringify({
      studentClass: classSelect.value,
      medium: mediumSelect.value,
      syllabus: syllabusSelect.value,
    })
  );
}

async function syncProfileFromBackend() {
  if (!currentSession) return;
  try {
    const { profile } = await apiFetch("/api/profile", { method: "GET" });
    if (profile) {
      if (profile.student_class) classSelect.value = profile.student_class;
      if (profile.medium) mediumSelect.value = profile.medium;
      if (profile.syllabus) syllabusSelect.value = profile.syllabus;
      saveLocalProfile();
    }
  } catch {
    // Keep localStorage profile silently on transient error
  }
}

async function handleProfileChange() {
  saveLocalProfile();
  addSystemNote(`Updated study profile: ${classSelect.value} • ${mediumSelect.value} • ${syllabusSelect.value}`);

  if (currentSession) {
    try {
      await apiFetch("/api/profile", {
        method: "PUT",
        body: JSON.stringify({
          studentClass: classSelect.value,
          medium: mediumSelect.value,
          syllabus: syllabusSelect.value,
        }),
      });
    } catch {
      // Non-blocking if persistence table is not created yet
    }
  }
}

classSelect.addEventListener("change", handleProfileChange);
mediumSelect.addEventListener("change", handleProfileChange);
syllabusSelect.addEventListener("change", handleProfileChange);

// Auth UI & Session Handling
function setAuthMode(mode) {
  authMode = mode;
  const isSignup = mode === "signup";

  loginTabBtn.classList.toggle("active", !isSignup);
  loginTabBtn.setAttribute("aria-selected", String(!isSignup));
  signupTabBtn.classList.toggle("active", isSignup);
  signupTabBtn.setAttribute("aria-selected", String(isSignup));

  nameFieldGroup.classList.toggle("hidden", !isSignup);
  authHeading.textContent = isSignup ? "Create your Study Buddy account" : "Welcome back, Student";
  authSubtext.textContent = isSignup
    ? "Sign up with your email to save your study sessions and start learning."
    : "Sign in to open your study workspace and step-by-step homework tutor.";
  authPasswordInput.autocomplete = isSignup ? "new-password" : "current-password";
  authSubmitBtn.textContent = isSignup ? "Create Account" : "Login";
  clearFeedback(authFeedback);
}

loginTabBtn.addEventListener("click", () => setAuthMode("login"));
signupTabBtn.addEventListener("click", () => setAuthMode("signup"));

async function applyAuthSession(session) {
  const nextUser = session?.user || null;
  const previousUserId = currentUser?.id || null;
  const wasLoggedIn = Boolean(currentUser);

  currentSession = session || null;
  currentUser = nextUser;

  if (nextUser) {
    const fullName = nextUser.user_metadata?.full_name?.trim();
    const email = nextUser.email || "Student";
    const fallbackName = email.includes("@") ? email.split("@")[0] : email;
    studentBadge.textContent = `👤 ${fullName || fallbackName}`;
    studentBadge.title = email;
    studentBadge.classList.remove("hidden");
    logoutBtn.classList.remove("hidden");

    authSection.classList.add("hidden");
    workspaceSection.classList.remove("hidden");
    clearFeedback(authFeedback);

    if (!wasLoggedIn || previousUserId !== nextUser.id) {
      resetChatWorkspace();
      await syncProfileFromBackend();
      await loadChatHistoryFromBackend();
    }
  } else {
    activeSessionEpoch += 1;
    stopVideoPlayer();
    videoPanel.classList.add("hidden");
    studentBadge.textContent = "";
    studentBadge.removeAttribute("title");
    studentBadge.classList.add("hidden");
    logoutBtn.classList.add("hidden");

    workspaceSection.classList.add("hidden");
    authSection.classList.remove("hidden");
    resetChatWorkspace();
  }
}

function showFeedback(el, message, type) {
  el.textContent = message;
  el.classList.remove("hidden", "error", "success");
  el.classList.add(type);
}

function clearFeedback(el) {
  el.textContent = "";
  el.classList.add("hidden");
  el.classList.remove("error", "success");
}

authForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  clearFeedback(authFeedback);

  if (!supabaseClient) {
    showFeedback(authFeedback, "Please configure Supabase in .env or Settings first.", "error");
    openSettingsModal();
    return;
  }

  const email = authEmailInput.value.trim();
  const password = authPasswordInput.value;
  const fullName = authNameInput.value.trim();

  if (!email || !password) {
    showFeedback(authFeedback, "Please enter both your email and password.", "error");
    return;
  }

  authSubmitBtn.disabled = true;
  authSubmitBtn.textContent = authMode === "signup" ? "Creating Account..." : "Logging in...";

  try {
    if (authMode === "signup") {
      const signUpPayload = { email, password };
      if (fullName) {
        signUpPayload.options = { data: { full_name: fullName } };
      }

      const { data, error } = await supabaseClient.auth.signUp(signUpPayload);
      if (error) throw error;

      if (data.session) {
        await applyAuthSession(data.session);
      } else if (data.user) {
        showFeedback(
          authFeedback,
          "Account created! Please check your email to verify your address, then log in.",
          "success"
        );
        setAuthMode("login");
      }
    } else {
      const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
      if (error) throw error;
      await applyAuthSession(data.session);
    }
    authPasswordInput.value = "";
  } catch (err) {
    showFeedback(authFeedback, err.message || "Authentication failed.", "error");
  } finally {
    authSubmitBtn.disabled = false;
    authSubmitBtn.textContent = authMode === "signup" ? "Create Account" : "Login";
  }
});

logoutBtn.addEventListener("click", async () => {
  if (!supabaseClient) {
    await applyAuthSession(null);
    return;
  }
  logoutBtn.disabled = true;
  try {
    await supabaseClient.auth.signOut();
    await applyAuthSession(null);
  } catch (err) {
    addSystemNote(`Logout error: ${err.message}`);
  } finally {
    logoutBtn.disabled = false;
  }
});

// Settings Modal
function openSettingsModal() {
  geminiKeyInput.value = localOverrides.geminiKey;
  supabaseUrlInput.value = localOverrides.supabaseUrl;
  supabaseKeyInput.value = localOverrides.supabaseKey;
  supabaseSqlSnippet.value = SUPABASE_SQL_SNIPPET;
  clearFeedback(settingsFeedback);
  updateConfigIndicators();
  settingsModal.classList.add("open");
  geminiKeyInput.focus();
}

let sqlCopyTimer = null;
copySqlBtn.addEventListener("click", async () => {
  try {
    await copyTextToClipboard(SUPABASE_SQL_SNIPPET);
    copySqlBtn.textContent = "✅ Copied!";
    if (sqlCopyTimer) clearTimeout(sqlCopyTimer);
    sqlCopyTimer = setTimeout(() => {
      copySqlBtn.textContent = "📋 Copy SQL";
    }, 1500);
  } catch {
    copySqlBtn.textContent = "⚠️ Copy failed";
  }
});

function closeSettingsModal() {
  settingsModal.classList.remove("open");
}

openSettingsBtn.addEventListener("click", openSettingsModal);
openSettingsFromAuthBtn.addEventListener("click", openSettingsModal);
openSettingsFromChatBtn.addEventListener("click", openSettingsModal);
closeSettingsBtn.addEventListener("click", closeSettingsModal);
closeSettingsXBtn.addEventListener("click", closeSettingsModal);

settingsModal.addEventListener("click", (e) => {
  if (e.target === settingsModal) {
    closeSettingsModal();
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && settingsModal.classList.contains("open")) {
    closeSettingsModal();
  }
});

settingsForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  clearFeedback(settingsFeedback);

  const geminiKey = geminiKeyInput.value.trim();
  const supabaseUrl = supabaseUrlInput.value.trim();
  const supabaseKey = supabaseKeyInput.value.trim();

  if (supabaseUrl) {
    try {
      const parsed = new URL(supabaseUrl);
      if (!["http:", "https:"].includes(parsed.protocol)) {
        throw new Error("URL must use http or https.");
      }
    } catch {
      showFeedback(settingsFeedback, "Please enter a valid Supabase Project URL (e.g., https://xyz.supabase.co).", "error");
      return;
    }
  }

  if ((supabaseUrl && !supabaseKey) || (!supabaseUrl && supabaseKey)) {
    showFeedback(settingsFeedback, "Please provide both Supabase Project URL and Publishable/Anon Key.", "error");
    return;
  }

  const supabaseChanged =
    supabaseUrl !== localOverrides.supabaseUrl || supabaseKey !== localOverrides.supabaseKey;

  saveLocalOverrides({ geminiKey, supabaseUrl, supabaseKey });
  updateConfigIndicators();

  if (supabaseChanged || !supabaseClient) {
    await initSupabaseClient();
  }

  closeSettingsModal();
  if (currentUser) {
    addSystemNote("Settings saved.");
  }
});

// Image Upload & Preview
function clearAttachedImage() {
  imageInput.value = "";
  attachedImage = null;
  imagePreviewThumb.removeAttribute("src");
  imagePreviewName.textContent = "";
  imagePreviewBar.classList.add("hidden");
}

imageInput.addEventListener("change", () => {
  const file = imageInput.files?.[0];
  if (!file) {
    clearAttachedImage();
    return;
  }

  const reader = new FileReader();
  reader.onload = () => {
    const dataUrl = String(reader.result || "");
    const base64 = dataUrl.split(",")[1] || "";
    attachedImage = {
      base64,
      mimeType: file.type || "image/jpeg",
      dataUrl,
      fileName: file.name,
    };
    imagePreviewThumb.src = dataUrl;
    imagePreviewName.textContent = file.name;
    imagePreviewBar.classList.remove("hidden");
  };
  reader.readAsDataURL(file);
});

clearImgBtn.addEventListener("click", clearAttachedImage);

// Chat Workspace & Persistence
function resetChatWorkspace() {
  chatTurns = [];
  clearAttachedImage();
  promptInput.value = "";
  chatBox.innerHTML = "";
  stopVideoPlayer();
  videoPanel.classList.add("hidden");
  relatedLessonsSection.classList.add("hidden");
  relatedLessonsList.innerHTML = "";

  const row = document.createElement("div");
  row.className = "msg-row bot";
  const bubble = document.createElement("div");
  bubble.className = "msg";
  bubble.textContent = WELCOME_MESSAGE;
  row.appendChild(bubble);
  chatBox.appendChild(row);
}

async function loadChatHistoryFromBackend() {
  if (!currentSession) return;
  try {
    const { messages, persistenceAvailable } = await apiFetch("/api/messages", { method: "GET" });
    backendStatusLabel.textContent = persistenceAvailable
      ? "Backend + Supabase DB synced"
      : "Backend connected (Session-only chat until SQL schema is added)";

    if (!persistenceAvailable || !Array.isArray(messages) || messages.length === 0) {
      return;
    }

    resetChatWorkspace();
    for (let i = 0; i < messages.length; i += 1) {
      const msg = messages[i];
      if (msg.role === "user") {
        const displayUserText = msg.has_image ? `${msg.content} (photo attached earlier)` : msg.content;
        addUserMessage(displayUserText, null);

        const nextMsg = messages[i + 1];
        if (nextMsg && nextMsg.role === "model") {
          const turnIndex = chatTurns.length;
          chatTurns.push({
            userParts: [{ text: msg.content }],
            modelText: nextMsg.content,
            modelMessageId: nextMsg.id,
          });
          const controller = createBotMessageRow(nextMsg.content, turnIndex);
          controller.setFinalText(nextMsg.content, nextMsg.rating || null);
          i += 1;
        }
      }
    }
  } catch {
    backendStatusLabel.textContent = "Backend connected";
  }
}

clearChatBtn.addEventListener("click", async () => {
  resetChatWorkspace();
  if (currentSession) {
    try {
      await apiFetch("/api/messages", { method: "DELETE" });
    } catch {
      // Ignore if DB schema is not enabled yet
    }
  }
});

function addSystemNote(text) {
  const div = document.createElement("div");
  div.className = "system-note";
  div.textContent = text;
  chatBox.appendChild(div);
  chatBox.scrollTop = chatBox.scrollHeight;
}

function addUserMessage(text, imgSrc = null) {
  const row = document.createElement("div");
  row.className = "msg-row user";

  const bubble = document.createElement("div");
  bubble.className = "msg";
  bubble.textContent = text;

  if (imgSrc) {
    const img = document.createElement("img");
    img.src = imgSrc;
    img.alt = "Uploaded homework photo";
    img.className = "preview-img";
    bubble.appendChild(img);
  }

  row.appendChild(bubble);
  chatBox.appendChild(row);
  chatBox.scrollTop = chatBox.scrollHeight;
}

function buildUserParts(promptText, imageObj) {
  const parts = [];
  if (imageObj) {
    parts.push({
      inlineData: {
        data: imageObj.base64,
        mimeType: imageObj.mimeType,
      },
    });
  }
  parts.push({
    text: promptText || "Please check this homework photo and guide me step by step.",
  });
  return parts;
}

function buildConversationContents(upToTurnIndex) {
  const contents = [];
  for (let i = 0; i < upToTurnIndex; i += 1) {
    const turn = chatTurns[i];
    if (!turn || !turn.modelText) continue;
    contents.push({ role: "user", parts: turn.userParts });
    contents.push({ role: "model", parts: [{ text: turn.modelText }] });
  }
  const targetTurn = chatTurns[upToTurnIndex];
  contents.push({ role: "user", parts: targetTurn.userParts });
  return contents;
}

async function requestTutorReplyForTurn(turnIndex) {
  const contents = buildConversationContents(turnIndex);
  const data = await apiFetch("/api/chat", {
    method: "POST",
    body: JSON.stringify({
      contents,
      studentClass: classSelect.value,
      medium: mediumSelect.value,
      syllabus: syllabusSelect.value,
    }),
  });
  return data.reply;
}

async function persistTurnRating(turnIndex, rating) {
  const messageId = chatTurns[turnIndex]?.modelMessageId;
  if (!messageId || !currentSession) return;
  try {
    await apiFetch(`/api/messages/${encodeURIComponent(messageId)}`, {
      method: "PATCH",
      body: JSON.stringify({ rating }),
    });
  } catch {
    // Non-blocking
  }
}

async function copyTextToClipboard(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const temp = document.createElement("textarea");
  temp.value = text;
  temp.setAttribute("readonly", "");
  temp.style.position = "fixed";
  temp.style.opacity = "0";
  document.body.appendChild(temp);
  temp.select();
  document.execCommand("copy");
  document.body.removeChild(temp);
}

function createBotMessageRow(initialText, turnIndex) {
  const row = document.createElement("div");
  row.className = "msg-row bot";

  const bubble = document.createElement("div");
  bubble.className = "msg";
  bubble.textContent = initialText;
  row.appendChild(bubble);

  const actions = document.createElement("div");
  actions.className = "msg-actions hidden";

  const likeBtn = document.createElement("button");
  likeBtn.type = "button";
  likeBtn.className = "action-btn";
  likeBtn.textContent = "👍 Like";

  const dislikeBtn = document.createElement("button");
  dislikeBtn.type = "button";
  dislikeBtn.className = "action-btn";
  dislikeBtn.textContent = "👎 Dislike";

  const copyBtn = document.createElement("button");
  copyBtn.type = "button";
  copyBtn.className = "action-btn";
  copyBtn.textContent = "📋 Copy";

  const redoBtn = document.createElement("button");
  redoBtn.type = "button";
  redoBtn.className = "action-btn";
  redoBtn.textContent = "🔄 Redo";

  const videoBtn = document.createElement("button");
  videoBtn.type = "button";
  videoBtn.className = "action-btn";
  videoBtn.textContent = "🎬 Explain with Video";

  let rating = null;
  let copyTimer = null;

  function applyRatingUI(nextRating) {
    rating = nextRating;
    likeBtn.classList.toggle("active-like", rating === "like");
    dislikeBtn.classList.toggle("active-dislike", rating === "dislike");
  }

  likeBtn.addEventListener("click", () => {
    const nextRating = rating === "like" ? null : "like";
    applyRatingUI(nextRating);
    persistTurnRating(turnIndex, nextRating);
  });

  dislikeBtn.addEventListener("click", () => {
    const nextRating = rating === "dislike" ? null : "dislike";
    applyRatingUI(nextRating);
    persistTurnRating(turnIndex, nextRating);
  });

  copyBtn.addEventListener("click", async () => {
    try {
      await copyTextToClipboard(bubble.textContent);
      copyBtn.textContent = "✅ Copied!";
      if (copyTimer) clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        copyBtn.textContent = "📋 Copy";
      }, 1500);
    } catch {
      copyBtn.textContent = "⚠️ Copy failed";
    }
  });

  redoBtn.addEventListener("click", async () => {
    if (!hasEffectiveGemini()) {
      openSettingsModal();
      return;
    }

    const requestEpoch = activeSessionEpoch;
    applyRatingUI(null);
    bubble.textContent = "Regenerating...";
    redoBtn.disabled = true;
    sendBtn.disabled = true;

    try {
      const reply = await requestTutorReplyForTurn(turnIndex);
      if (requestEpoch !== activeSessionEpoch) return;

      chatTurns[turnIndex].modelText = reply;
      bubble.textContent = reply;
      likeBtn.disabled = false;
      dislikeBtn.disabled = false;
      copyBtn.disabled = false;

      const messageId = chatTurns[turnIndex].modelMessageId;
      if (messageId && currentSession) {
        apiFetch(`/api/messages/${encodeURIComponent(messageId)}`, {
          method: "PATCH",
          body: JSON.stringify({ content: reply, rating: null }),
        }).catch(() => {});
      }
    } catch (err) {
      if (requestEpoch !== activeSessionEpoch) return;
      bubble.textContent = `Error: ${err.message || "Could not regenerate response."}`;
    } finally {
      if (requestEpoch === activeSessionEpoch) {
        redoBtn.disabled = false;
        sendBtn.disabled = false;
        chatBox.scrollTop = chatBox.scrollHeight;
      }
    }
  });

  videoBtn.addEventListener("click", () => {
    openVideoExplainerForTurn(turnIndex);
  });

  actions.append(likeBtn, dislikeBtn, copyBtn, redoBtn, videoBtn);
  row.appendChild(actions);
  chatBox.appendChild(row);
  chatBox.scrollTop = chatBox.scrollHeight;

  return {
    setFinalText(text, initialRating = null) {
      bubble.textContent = text;
      applyRatingUI(initialRating);
      likeBtn.disabled = false;
      dislikeBtn.disabled = false;
      copyBtn.disabled = false;
      videoBtn.disabled = false;
      actions.classList.remove("hidden");
      chatBox.scrollTop = chatBox.scrollHeight;
    },
    setErrorText(errMsg) {
      bubble.textContent = `Error: ${errMsg}`;
      likeBtn.disabled = true;
      dislikeBtn.disabled = true;
      copyBtn.disabled = false;
      videoBtn.disabled = true;
      actions.classList.remove("hidden");
      chatBox.scrollTop = chatBox.scrollHeight;
    },
  };
}

async function handleSend() {
  const text = promptInput.value.trim();
  if (!text && !attachedImage) return;

  if (!hasEffectiveGemini()) {
    openSettingsModal();
    return;
  }

  const currentImg = attachedImage;
  const userParts = buildUserParts(text, currentImg);
  const turnIndex = chatTurns.length;
  chatTurns.push({ userParts, modelText: null, modelMessageId: null });

  const displayUserText = text || "[Homework Photo]";
  addUserMessage(displayUserText, currentImg?.dataUrl || null);

  promptInput.value = "";
  clearAttachedImage();

  const requestEpoch = activeSessionEpoch;
  sendBtn.disabled = true;
  const botController = createBotMessageRow("Thinking...", turnIndex);

  try {
    const reply = await requestTutorReplyForTurn(turnIndex);
    if (requestEpoch !== activeSessionEpoch) return;

    chatTurns[turnIndex].modelText = reply;
    botController.setFinalText(reply);

    // Optionally persist to Supabase DB if schema.sql is applied
    apiFetch("/api/messages", {
      method: "POST",
      body: JSON.stringify({
        userText: displayUserText,
        modelText: reply,
        hasImage: Boolean(currentImg),
        studentClass: classSelect.value,
        medium: mediumSelect.value,
        syllabus: syllabusSelect.value,
      }),
    })
      .then((saved) => {
        if (requestEpoch === activeSessionEpoch && saved?.modelMessageId) {
          chatTurns[turnIndex].modelMessageId = saved.modelMessageId;
        }
      })
      .catch(() => {});
  } catch (err) {
    if (requestEpoch !== activeSessionEpoch) return;
    botController.setErrorText(err.message || "Failed to contact Study Buddy backend.");
  } finally {
    if (requestEpoch === activeSessionEpoch) {
      sendBtn.disabled = false;
      promptInput.focus();
    }
  }
}

sendBtn.addEventListener("click", handleSend);
promptInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    handleSend();
  }
});

// =========================================================
// Interactive Canvas + Web Speech API Video Explainer
// =========================================================
const videoState = {
  slides: [],
  currentIndex: 0,
  elapsedInSlideMs: 0,
  isPlaying: false,
  playbackSpeed: 1,
  voiceEnabled: true,
  rafId: null,
  lastFrameTs: 0,
  isSpeaking: false,
  speechUtteranceId: 0,
  currentQuestion: "",
  currentExplanation: "",
};

const KEYWORD_PATTERN =
  /\b(equation|formula|step|hint|variable|solve|slope|angle|triangle|circle|radius|area|perimeter|volume|fraction|ratio|percent|velocity|acceleration|force|energy|photosynthesis|atom|molecule|cell|theorem|pythagoras|quadratic|linear|exponent|factor|root)\b/gi;

function stripMarkdown(text) {
  return String(text || "")
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^#+\s*/gm, "")
    .trim();
}

function extractFormulas(text) {
  const formulas = [];
  const lines = String(text || "").split(/\n+/);
  for (const rawLine of lines) {
    const clean = stripMarkdown(rawLine);
    const hasMathSymbol = /[=^√π²³×÷]|(\b[a-zA-Z0-9]+\s*[\+\-\*\/]\s*[a-zA-Z0-9]+)/.test(clean);
    if (hasMathSymbol && clean.length >= 3 && clean.length <= 68) {
      formulas.push(clean);
    }
  }
  return formulas.slice(0, 2);
}

function extractKeywords(text) {
  const found = new Set();
  const boldMatches = String(text || "").matchAll(/\*\*([^*]{2,28})\*\*|`([^`]{2,28})`/g);
  for (const m of boldMatches) {
    const kw = (m[1] || m[2] || "").trim();
    if (kw) found.add(kw);
  }
  const domainMatches = String(text || "").match(KEYWORD_PATTERN) || [];
  for (const word of domainMatches) {
    found.add(word.toLowerCase());
  }
  return Array.from(found).slice(0, 4);
}

function detectDiagramType(text) {
  const lower = String(text || "").toLowerCase();
  if (/(triangle|angle|circle|radius|diameter|rectangle|square|perimeter|area|pythagoras|graph|axis)/.test(lower)) {
    return "geometry";
  }
  if (/[=^√π²³]|equation|formula|solve|variable|coefficient/.test(lower)) {
    return "equation";
  }
  return "flow";
}

function estimateSlideDurationMs(text) {
  const words = stripMarkdown(text).split(/\s+/).filter(Boolean).length;
  return Math.max(4500, Math.min(11500, words * 420 + 2000));
}

function parseExplanationToSlides(title, questionText, explanationText) {
  const cleanExplanation = String(explanationText || "").trim();
  const cleanQuestion = String(questionText || "Homework Concept").trim();

  const slides = [
    {
      badge: "Overview",
      heading: title || "Step-by-Step Study Guide",
      body: cleanQuestion,
      formulas: extractFormulas(cleanQuestion),
      keywords: [classSelect.value, syllabusSelect.value, mediumSelect.value],
      diagramType: detectDiagramType(`${cleanQuestion} ${cleanExplanation}`),
      narration: `Let's walk through: ${stripMarkdown(cleanQuestion)}. Tailored for ${classSelect.value}, ${syllabusSelect.value}.`,
      durationMs: 4800,
    },
  ];

  // Split explanation into numbered/bulleted steps or paragraphs
  let chunks = cleanExplanation
    .split(/\n(?=\s*(?:\d+[\.\)]|[-*•]|Step\s+\d+[:.\s]))/i)
    .map((c) => c.trim())
    .filter(Boolean);

  if (chunks.length <= 1) {
    chunks = cleanExplanation
      .split(/\n{2,}/)
      .map((c) => c.trim())
      .filter(Boolean);
  }

  if (chunks.length <= 1) {
    const sentences = cleanExplanation.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [cleanExplanation];
    chunks = [];
    for (let i = 0; i < sentences.length; i += 2) {
      chunks.push(sentences.slice(i, i + 2).join(" ").trim());
    }
  }

  chunks.slice(0, 6).forEach((chunk, idx) => {
    const cleanChunk = stripMarkdown(chunk);
    slides.push({
      badge: `Step ${idx + 1}`,
      heading: `Step ${idx + 1} — Guided Breakdown`,
      body: cleanChunk,
      formulas: extractFormulas(chunk),
      keywords: extractKeywords(chunk),
      diagramType: detectDiagramType(chunk),
      narration: cleanChunk,
      durationMs: estimateSlideDurationMs(cleanChunk),
    });
  });

  return slides;
}

function wrapCanvasText(ctx, text, maxWidth) {
  const words = String(text || "").split(/\s+/).filter(Boolean);
  const lines = [];
  let current = "";
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function getCanvasPalette() {
  const styles = getComputedStyle(document.body);
  const readVar = (name, fallback) => styles.getPropertyValue(name).trim() || fallback;
  return {
    bg: readVar("--bg-card", "#ffffff"),
    subtle: readVar("--bg-subtle", "#f8fafc"),
    control: readVar("--bg-control", "#f1f5f9"),
    heading: readVar("--text-heading", "#0f172a"),
    main: readVar("--text-main", "#1e293b"),
    muted: readVar("--text-muted", "#64748b"),
    border: readVar("--border-strong", "#cbd5e1"),
    accent: readVar("--accent", "#2563eb"),
    noteBg: readVar("--note-bg", "#eff6ff"),
    noteText: readVar("--note-text", "#1e40af"),
  };
}

function drawDiagram(ctx, diagramType, x, y, w, h, progress, palette, slideIndex) {
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, 12);
  ctx.fillStyle = palette.subtle;
  ctx.fill();
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = palette.muted;
  ctx.font = "600 12px system-ui, sans-serif";
  ctx.fillText("VISUAL DIAGRAM", x + 14, y + 22);

  const cx = x + w / 2;
  const cy = y + h / 2 + 10;

  if (diagramType === "geometry") {
    const scale = Math.min(1, progress * 1.6);
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - 75, cy + 55);
    ctx.lineTo(cx - 75 + 150 * scale, cy + 55);
    if (progress > 0.25) {
      const s2 = Math.min(1, (progress - 0.25) * 1.8);
      ctx.lineTo(cx + 75 - 150 * s2, cy + 55 - 105 * s2);
    }
    if (progress > 0.55) {
      ctx.closePath();
    }
    ctx.stroke();

    // Right-angle marker
    ctx.strokeStyle = palette.muted;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(cx - 75, cy + 39, 16, 16);

    ctx.fillStyle = palette.heading;
    ctx.font = "600 13px system-ui, sans-serif";
    if (progress > 0.35) ctx.fillText("a", cx - 90, cy + 4);
    if (progress > 0.55) ctx.fillText("b", cx - 4, cy + 74);
    if (progress > 0.75) ctx.fillText("c", cx + 10, cy - 2);
  } else if (diagramType === "equation") {
    const steps = ["Identify Given", "Apply Rule", "Check Hint"];
    const boxW = w - 36;
    steps.forEach((label, idx) => {
      const reveal = Math.max(0, Math.min(1, progress * 2.2 - idx * 0.45));
      if (reveal <= 0) return;
      const by = y + 38 + idx * 54;
      ctx.globalAlpha = reveal;
      drawRoundedRect(ctx, x + 18, by, boxW, 38, 8);
      ctx.fillStyle = idx === 1 ? palette.noteBg : palette.bg;
      ctx.fill();
      ctx.strokeStyle = idx === 1 ? palette.accent : palette.border;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = idx === 1 ? palette.noteText : palette.heading;
      ctx.font = "600 13px system-ui, sans-serif";
      ctx.fillText(`${idx + 1}. ${label}`, x + 32, by + 24);
    });
  } else {
    // Animated step flow nodes
    const total = Math.max(2, Math.min(4, videoState.slides.length));
    const spacing = (h - 64) / total;
    for (let i = 0; i < total; i += 1) {
      const ny = y + 48 + i * spacing;
      const active = i <= slideIndex;
      const pulse = i === slideIndex ? 2 + Math.sin(progress * Math.PI * 3) * 2 : 0;

      if (i < total - 1) {
        ctx.strokeStyle = i < slideIndex ? palette.accent : palette.border;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x + 36, ny + 14);
        ctx.lineTo(x + 36, ny + spacing - 14);
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.arc(x + 36, ny, 12 + pulse * 0.4, 0, Math.PI * 2);
      ctx.fillStyle = active ? palette.accent : palette.control;
      ctx.fill();

      ctx.fillStyle = active ? "#ffffff" : palette.muted;
      ctx.font = "700 12px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(String(i + 1), x + 36, ny + 4);
      ctx.textAlign = "left";

      ctx.fillStyle = active ? palette.heading : palette.muted;
      ctx.font = active ? "600 13px system-ui, sans-serif" : "500 13px system-ui, sans-serif";
      ctx.fillText(i === 0 ? "Question Goal" : `Concept Step ${i}`, x + 60, ny + 4);
    }
  }
  ctx.restore();
}

function drawCurrentVideoFrame() {
  const ctx = videoCanvas.getContext("2d");
  if (!ctx || videoState.slides.length === 0) return;

  const slide = videoState.slides[videoState.currentIndex];
  const palette = getCanvasPalette();
  const W = videoCanvas.width;
  const H = videoCanvas.height;
  const slideProgress = Math.max(0.05, Math.min(1, videoState.elapsedInSlideMs / slide.durationMs));

  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, W, H);

  // Header strip
  ctx.fillStyle = palette.subtle;
  ctx.fillRect(0, 0, W, 56);
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, 56);
  ctx.lineTo(W, 56);
  ctx.stroke();

  // Slide badge
  drawRoundedRect(ctx, 24, 14, 96, 28, 14);
  ctx.fillStyle = palette.accent;
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 13px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(slide.badge, 72, 33);
  ctx.textAlign = "left";

  // Profile label in header
  ctx.fillStyle = palette.muted;
  ctx.font = "600 13px system-ui, sans-serif";
  ctx.fillText(`${classSelect.value} • ${syllabusSelect.value} • ${mediumSelect.value}`, 134, 33);

  // Slide counter on right
  ctx.textAlign = "right";
  ctx.fillText(`${videoState.currentIndex + 1} / ${videoState.slides.length}`, W - 24, 33);
  ctx.textAlign = "left";

  // Slide Heading
  ctx.fillStyle = palette.heading;
  ctx.font = "700 22px system-ui, sans-serif";
  ctx.fillText(slide.heading, 24, 94);

  // Animated body lines (left column)
  const bodyMaxW = 470;
  ctx.font = "500 16px system-ui, sans-serif";
  const lines = wrapCanvasText(ctx, slide.body, bodyMaxW).slice(0, 7);
  lines.forEach((line, idx) => {
    const lineAlpha = Math.max(0.18, Math.min(1, slideProgress * 2.5 - idx * 0.18));
    ctx.save();
    ctx.globalAlpha = lineAlpha;
    ctx.fillStyle = palette.main;
    ctx.fillText(line, 24, 130 + idx * 26);
    ctx.restore();
  });

  // Highlighted Formula Callout Box
  if (slide.formulas.length > 0) {
    const fy = 318;
    const fw = bodyMaxW;
    drawRoundedRect(ctx, 24, fy, fw, 52, 10);
    ctx.fillStyle = palette.noteBg;
    ctx.fill();
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = palette.noteText;
    ctx.font = "700 15px ui-monospace, SFMono-Regular, Menlo, monospace";
    const formulaText = slide.formulas[0].slice(0, 46);
    ctx.fillText(formulaText, 38, fy + 31);

    // Animated underline sweep
    const uw = Math.min(fw - 28, ctx.measureText(formulaText).width * Math.min(1, slideProgress * 1.5));
    ctx.fillStyle = palette.accent;
    ctx.fillRect(38, fy + 38, uw, 2.5);
  }

  // Right-side animated diagram
  drawDiagram(ctx, slide.diagramType, 520, 78, 256, 292, slideProgress, palette, videoState.currentIndex);

  // Highlighted Keywords Strip
  if (slide.keywords.length > 0) {
    let kx = 24;
    const ky = 392;
    ctx.font = "600 12px system-ui, sans-serif";
    slide.keywords.forEach((kw, idx) => {
      const label = `# ${kw}`;
      const pillW = Math.min(155, ctx.measureText(label).width + 20);
      if (kx + pillW > W - 24) return;
      const lit = slideProgress > idx * 0.18;
      drawRoundedRect(ctx, kx, ky, pillW, 26, 13);
      ctx.fillStyle = lit ? palette.noteBg : palette.control;
      ctx.fill();
      ctx.strokeStyle = lit ? palette.accent : palette.border;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = lit ? palette.noteText : palette.muted;
      ctx.fillText(label, kx + 10, ky + 17);
      kx += pillW + 8;
    });
  }

  // Bottom stage progress bar
  const totalSlides = videoState.slides.length;
  const overallProgress = (videoState.currentIndex + slideProgress) / totalSlides;
  ctx.fillStyle = palette.control;
  ctx.fillRect(0, H - 6, W, 6);
  ctx.fillStyle = palette.accent;
  ctx.fillRect(0, H - 6, W * overallProgress, 6);

  // Sync range timeline & status labels
  videoTimeline.value = String(Math.round(overallProgress * 1000));
  videoProgressLabel.textContent = `Slide ${videoState.currentIndex + 1} / ${totalSlides}`;
  videoSlideStatus.textContent = `${slide.badge}: ${slide.heading}`;
}

function getSpeechLangForMedium() {
  const m = mediumSelect.value;
  if (m.includes("Tamil") && !m.includes("Bilingual")) return "ta-IN";
  if (m.includes("Hindi")) return "hi-IN";
  return "en-IN";
}

function cancelSpeech() {
  videoState.speechUtteranceId += 1;
  videoState.isSpeaking = false;
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}

function speakCurrentSlide() {
  cancelSpeech();
  if (!videoState.voiceEnabled || !("speechSynthesis" in window)) return;
  const slide = videoState.slides[videoState.currentIndex];
  if (!slide?.narration) return;

  const uttId = videoState.speechUtteranceId;
  const utterance = new SpeechSynthesisUtterance(slide.narration);
  utterance.lang = getSpeechLangForMedium();
  utterance.rate = videoState.playbackSpeed;
  videoState.isSpeaking = true;

  utterance.onend = () => {
    if (uttId !== videoState.speechUtteranceId) return;
    videoState.isSpeaking = false;
    if (videoState.isPlaying) {
      advanceSlideOrFinish();
    }
  };
  utterance.onerror = () => {
    if (uttId !== videoState.speechUtteranceId) return;
    videoState.isSpeaking = false;
  };

  window.speechSynthesis.speak(utterance);
}

function advanceSlideOrFinish() {
  if (videoState.currentIndex < videoState.slides.length - 1) {
    videoState.currentIndex += 1;
    videoState.elapsedInSlideMs = 0;
    drawCurrentVideoFrame();
    speakCurrentSlide();
  } else {
    videoState.elapsedInSlideMs = videoState.slides[videoState.currentIndex].durationMs;
    pauseVideoPlayer();
    drawCurrentVideoFrame();
  }
}

function videoTick(ts) {
  if (!videoState.isPlaying) return;
  if (!videoState.lastFrameTs) videoState.lastFrameTs = ts;
  const dt = Math.min(120, ts - videoState.lastFrameTs) * videoState.playbackSpeed;
  videoState.lastFrameTs = ts;

  const slide = videoState.slides[videoState.currentIndex];
  if (!slide) {
    pauseVideoPlayer();
    return;
  }

  videoState.elapsedInSlideMs += dt;

  // Advance when slide duration finishes (wait briefly if voiceover is actively speaking)
  const overMaxWait = videoState.elapsedInSlideMs >= slide.durationMs + 4000;
  if (videoState.elapsedInSlideMs >= slide.durationMs && (!videoState.isSpeaking || overMaxWait)) {
    advanceSlideOrFinish();
    if (!videoState.isPlaying) return;
  }

  drawCurrentVideoFrame();
  videoState.rafId = requestAnimationFrame(videoTick);
}

function startVideoPlayer() {
  if (videoState.slides.length === 0) return;
  if (
    videoState.currentIndex === videoState.slides.length - 1 &&
    videoState.elapsedInSlideMs >= videoState.slides[videoState.currentIndex].durationMs
  ) {
    videoState.currentIndex = 0;
    videoState.elapsedInSlideMs = 0;
  }
  videoState.isPlaying = true;
  videoState.lastFrameTs = 0;
  videoPlayPauseBtn.textContent = "⏸ Pause";
  speakCurrentSlide();
  if (videoState.rafId) cancelAnimationFrame(videoState.rafId);
  videoState.rafId = requestAnimationFrame(videoTick);
}

function pauseVideoPlayer() {
  videoState.isPlaying = false;
  if (videoState.rafId) {
    cancelAnimationFrame(videoState.rafId);
    videoState.rafId = null;
  }
  cancelSpeech();
  videoPlayPauseBtn.textContent = "▶ Play";
}

function stopVideoPlayer() {
  pauseVideoPlayer();
  videoState.currentIndex = 0;
  videoState.elapsedInSlideMs = 0;
}

function openVideoExplainerWithSlides({ title, question, explanation, slides }) {
  stopVideoPlayer();
  videoState.currentQuestion = question || "";
  videoState.currentExplanation = explanation || "";
  videoState.slides = slides;
  videoPanelTitle.textContent = title || "Interactive Video Explanation";
  videoPanel.classList.remove("hidden");
  relatedLessonsSection.classList.add("hidden");
  relatedLessonsList.innerHTML = "";
  drawCurrentVideoFrame();
  videoPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
  startVideoPlayer();
}

function openVideoExplainerForTurn(turnIndex) {
  const turn = chatTurns[turnIndex];
  if (!turn || !turn.modelText) return;
  const userTextPart = (turn.userParts || []).find((p) => typeof p.text === "string");
  const question = userTextPart?.text || "Homework Question";
  const slides = parseExplanationToSlides("Step-by-Step Video Explanation", question, turn.modelText);
  openVideoExplainerWithSlides({
    title: "Interactive Video Explanation",
    question,
    explanation: turn.modelText,
    slides,
  });
}

toggleVideoPanelBtn.addEventListener("click", () => {
  if (!videoPanel.classList.contains("hidden")) {
    stopVideoPlayer();
    videoPanel.classList.add("hidden");
    return;
  }

  for (let i = chatTurns.length - 1; i >= 0; i -= 1) {
    if (chatTurns[i]?.modelText) {
      openVideoExplainerForTurn(i);
      return;
    }
  }

  const fallbackSlides = parseExplanationToSlides(
    "Study Buddy Video Preview",
    "Ask a homework question or upload a photo to generate a custom animated walkthrough.",
    "1. Select your Class, Medium, and Syllabus above.\n2. Ask a homework question or upload a photo.\n3. Click 'Explain with Video' under any response to watch a narrated step-by-step breakdown."
  );
  openVideoExplainerWithSlides({
    title: "Study Buddy Video Preview",
    question: "How Study Buddy Video Explainer Works",
    explanation: WELCOME_MESSAGE,
    slides: fallbackSlides,
  });
});

closeVideoPanelBtn.addEventListener("click", () => {
  stopVideoPlayer();
  videoPanel.classList.add("hidden");
});

videoPlayPauseBtn.addEventListener("click", () => {
  if (videoState.isPlaying) {
    pauseVideoPlayer();
  } else {
    startVideoPlayer();
  }
});

videoReplayBtn.addEventListener("click", () => {
  stopVideoPlayer();
  drawCurrentVideoFrame();
  startVideoPlayer();
});

videoPrevSlideBtn.addEventListener("click", () => {
  if (videoState.slides.length === 0) return;
  videoState.currentIndex = Math.max(0, videoState.currentIndex - 1);
  videoState.elapsedInSlideMs = 0;
  drawCurrentVideoFrame();
  if (videoState.isPlaying) speakCurrentSlide();
});

videoNextSlideBtn.addEventListener("click", () => {
  if (videoState.slides.length === 0) return;
  videoState.currentIndex = Math.min(videoState.slides.length - 1, videoState.currentIndex + 1);
  videoState.elapsedInSlideMs = 0;
  drawCurrentVideoFrame();
  if (videoState.isPlaying) speakCurrentSlide();
});

videoSpeedSelect.addEventListener("change", () => {
  videoState.playbackSpeed = Number(videoSpeedSelect.value) || 1;
  if (videoState.isPlaying) {
    speakCurrentSlide();
  }
});

videoVoiceBtn.addEventListener("click", () => {
  videoState.voiceEnabled = !videoState.voiceEnabled;
  videoVoiceBtn.setAttribute("aria-pressed", String(videoState.voiceEnabled));
  videoVoiceBtn.textContent = videoState.voiceEnabled ? "🔊 Voice On" : "🔇 Muted";
  if (!videoState.voiceEnabled) {
    cancelSpeech();
  } else if (videoState.isPlaying) {
    speakCurrentSlide();
  }
});

videoTimeline.addEventListener("input", () => {
  if (videoState.slides.length === 0) return;
  const fraction = Math.max(0, Math.min(0.999, Number(videoTimeline.value) / 1000));
  const scaled = fraction * videoState.slides.length;
  const targetIdx = Math.min(videoState.slides.length - 1, Math.floor(scaled));
  const withinSlide = scaled - targetIdx;
  videoState.currentIndex = targetIdx;
  videoState.elapsedInSlideMs = withinSlide * videoState.slides[targetIdx].durationMs;
  drawCurrentVideoFrame();
  if (videoState.isPlaying) speakCurrentSlide();
});

function buildFallbackVideoLessons() {
  const topic = videoState.currentQuestion || `${classSelect.value} ${syllabusSelect.value} Core Concepts`;
  return [
    {
      title: `${topic.slice(0, 48)} — Step-by-Step Foundation`,
      chapter: `${classSelect.value} • ${syllabusSelect.value}`,
      duration: "4 min",
      whyHelpful: `Breaks down the core idea behind this topic in ${mediumSelect.value}.`,
      miniLessonSteps: [
        `Identify what is given and what the question asks for in ${classSelect.value} ${syllabusSelect.value}.`,
        "Write down the main formula or definition before substituting values.",
        "Solve one small intermediate step at a time and check units or signs.",
      ],
      searchQuery: `${classSelect.value} ${syllabusSelect.value} ${mediumSelect.value} ${topic}`,
    },
    {
      title: `Common Mistakes & Quick Check (${classSelect.value})`,
      chapter: "Exam Readiness",
      duration: "3 min",
      whyHelpful: "Highlights frequent sign, unit, and formula mistakes students make.",
      miniLessonSteps: [
        "Re-read the question carefully to verify every given value.",
        "Check if units match before applying any formula.",
        "Plug your result back into the original statement to verify.",
      ],
      searchQuery: `${classSelect.value} ${syllabusSelect.value} solved examples ${topic}`,
    },
  ];
}

function renderRelatedLessons(lessons) {
  relatedLessonsList.innerHTML = "";
  lessons.forEach((lesson) => {
    const card = document.createElement("div");
    card.className = "lesson-card";

    const top = document.createElement("div");
    top.className = "lesson-card-top";

    const titleEl = document.createElement("h4");
    titleEl.className = "lesson-card-title";
    titleEl.textContent = lesson.title || "Study Video Lesson";

    const metaEl = document.createElement("span");
    metaEl.className = "lesson-card-meta";
    metaEl.textContent = `${lesson.chapter || syllabusSelect.value} • ${lesson.duration || "4 min"}`;

    top.append(titleEl, metaEl);

    const desc = document.createElement("p");
    desc.className = "lesson-card-desc";
    desc.textContent = lesson.whyHelpful || "";

    const actionsRow = document.createElement("div");
    actionsRow.className = "lesson-card-actions";

    const playHereBtn = document.createElement("button");
    playHereBtn.type = "button";
    playHereBtn.className = "primary small-btn";
    playHereBtn.textContent = "▶ Watch in Player";
    playHereBtn.addEventListener("click", () => {
      const stepsText = Array.isArray(lesson.miniLessonSteps)
        ? lesson.miniLessonSteps.map((s, idx) => `${idx + 1}. ${s}`).join("\n")
        : lesson.whyHelpful || "";
      const slides = parseExplanationToSlides(
        lesson.title,
        lesson.whyHelpful || lesson.title,
        stepsText
      );
      openVideoExplainerWithSlides({
        title: lesson.title,
        question: lesson.whyHelpful || lesson.title,
        explanation: stepsText,
        slides,
      });
    });

    const ytLink = document.createElement("a");
    ytLink.className = "lesson-ext-link";
    const query = lesson.searchQuery || `${classSelect.value} ${syllabusSelect.value} ${lesson.title}`;
    ytLink.href = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
    ytLink.target = "_blank";
    ytLink.rel = "noopener noreferrer";
    ytLink.textContent = "Search Video Topics ↗";

    actionsRow.append(playHereBtn, ytLink);
    card.append(top, desc, actionsRow);
    relatedLessonsList.appendChild(card);
  });
}

relatedLessonsBtn.addEventListener("click", async () => {
  relatedLessonsSection.classList.remove("hidden");
  relatedLessonsStatus.textContent = "Finding matching lessons...";
  relatedLessonsBtn.disabled = true;

  try {
    let lessons = [];
    if (hasEffectiveGemini() && currentSession) {
      const data = await apiFetch("/api/video-lessons", {
        method: "POST",
        body: JSON.stringify({
          question: videoState.currentQuestion,
          explanation: videoState.currentExplanation,
          studentClass: classSelect.value,
          medium: mediumSelect.value,
          syllabus: syllabusSelect.value,
        }),
      });
      lessons = Array.isArray(data?.lessons) ? data.lessons : [];
    }

    if (lessons.length === 0) {
      lessons = buildFallbackVideoLessons();
      relatedLessonsStatus.textContent = `Showing ${classSelect.value} • ${syllabusSelect.value} topics`;
    } else {
      relatedLessonsStatus.textContent = `Matched for ${classSelect.value} • ${mediumSelect.value} • ${syllabusSelect.value}`;
    }

    renderRelatedLessons(lessons);
  } catch {
    const fallback = buildFallbackVideoLessons();
    relatedLessonsStatus.textContent = `Showing ${classSelect.value} study topics`;
    renderRelatedLessons(fallback);
  } finally {
    relatedLessonsBtn.disabled = false;
  }
});

// Initialize Application
async function init() {
  initTheme();
  loadLocalProfile();
  await fetchServerConfig();
  updateConfigIndicators();
  await initSupabaseClient();
}

init();
