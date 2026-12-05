import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const THEME_KEY = "study_buddy_theme";
const PROFILE_KEY = "study_buddy_profile";
const SETTINGS_KEY = "study_buddy_settings";
const LEGACY_GEMINI_KEY = "study_buddy_gemini_api_key";

const WELCOME_MESSAGE =
  "Hi! Select your Class, Medium, and Syllabus above, then ask a question or upload a photo of your homework. I will guide you step by step!";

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
const clearChatBtn = document.getElementById("clearChatBtn");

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
    const displayName = nextUser.user_metadata?.full_name?.trim();
    const email = nextUser.email || "Student";
    studentBadge.textContent = displayName ? `${displayName} (${email})` : email;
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
    studentBadge.textContent = "";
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
  clearFeedback(settingsFeedback);
  updateConfigIndicators();
  settingsModal.classList.add("open");
  geminiKeyInput.focus();
}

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

  actions.append(likeBtn, dislikeBtn, copyBtn, redoBtn);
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
      actions.classList.remove("hidden");
      chatBox.scrollTop = chatBox.scrollHeight;
    },
    setErrorText(errMsg) {
      bubble.textContent = `Error: ${errMsg}`;
      likeBtn.disabled = true;
      dislikeBtn.disabled = true;
      copyBtn.disabled = false;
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

// Initialize Application
async function init() {
  initTheme();
  loadLocalProfile();
  await fetchServerConfig();
  updateConfigIndicators();
  await initSupabaseClient();
}

init();
