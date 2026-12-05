import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { GoogleGenAI } from "@google/genai";
import { createClient } from "@supabase/supabase-js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const GEMINI_MODEL = "gemini-4-hydrogen";

function cleanEnvValue(value, placeholderFragments = []) {
  const trimmed = String(value || "").trim();
  if (!trimmed) return "";
  if (placeholderFragments.some((fragment) => trimmed.includes(fragment))) return "";
  return trimmed;
}

const SERVER_GEMINI_KEY = cleanEnvValue(process.env.GEMINI_API_KEY, ["your_gemini_api_key"]);
const SERVER_SUPABASE_URL = cleanEnvValue(process.env.SUPABASE_URL, ["your-project-id.supabase.co"]);
const SERVER_SUPABASE_ANON_KEY = cleanEnvValue(process.env.SUPABASE_ANON_KEY, ["your_supabase_anon"]);

const app = express();
app.use(express.json({ limit: "15mb" }));
app.use(express.static(path.join(__dirname, "public")));

function buildSystemInstruction(studentClass = "Class 9", medium = "English Medium", syllabus = "CBSE/NCERT") {
  return `You are Study Buddy, a calm, focused AI homework tutor and distraction-prevention companion designed for students.

Current Student Study Profile:
- Grade / Class: ${studentClass}
- Medium of Instruction: ${medium}
- Board / Syllabus: ${syllabus}

Core Teaching & Focus Rules:
1. Match all explanations, vocabulary, formulas, notation, and examples strictly to ${studentClass} under the ${syllabus} syllabus.
2. Respond in ${medium}:
   - If "Tamil Medium" is selected, write clear Tamil explanations with standard subject terms.
   - If "Hindi Medium" is selected, write clear Hindi explanations with standard subject terms.
   - If "Bilingual English + Tamil" is selected, explain in simple English and reinforce key concepts and terms in Tamil.
   - If "English Medium" is selected, explain in clear, student-friendly English.
3. Keep responses concise, structured, and easy to read on a small LED display (short paragraphs or brief bullet points).
4. Never give the final homework answer right away. Guide the student step by step with one clear hint or guiding question at a time, and encourage them to try the next step.
5. If the student seems distracted, bored, overwhelmed, or goes off-topic (chatting about games, social media, etc.), gently acknowledge them without scolding, remind them of their study goal, and guide them back to their lesson.`;
}

function getSupabaseConfigForRequest(req) {
  if (SERVER_SUPABASE_URL && SERVER_SUPABASE_ANON_KEY) {
    return {
      url: SERVER_SUPABASE_URL,
      anonKey: SERVER_SUPABASE_ANON_KEY,
      source: "server",
    };
  }
  const headerUrl = String(req.headers["x-supabase-url"] || "").trim();
  const headerKey = String(req.headers["x-supabase-key"] || "").trim();
  if (headerUrl && headerKey) {
    return {
      url: headerUrl,
      anonKey: headerKey,
      source: "client",
    };
  }
  return null;
}

function isMissingSchemaError(error) {
  if (!error) return false;
  const code = String(error.code || "");
  const msg = String(error.message || "").toLowerCase();
  return code === "42P01" || code === "PGRST205" || msg.includes("could not find the table") || msg.includes("does not exist");
}

async function requireAuthenticatedUser(req, res, next) {
  const supaConfig = getSupabaseConfigForRequest(req);
  if (!supaConfig) {
    return res.status(503).json({
      error: "Supabase is not configured on the server yet. Add SUPABASE_URL and SUPABASE_ANON_KEY to .env or Settings.",
    });
  }

  const authHeader = String(req.headers.authorization || "");
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token) {
    return res.status(401).json({ error: "Missing Supabase authentication token. Please log in again." });
  }

  try {
    const supabase = createClient(supaConfig.url, supaConfig.anonKey, {
      global: {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      },
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data?.user) {
      return res.status(401).json({ error: error?.message || "Invalid or expired student session." });
    }

    req.supabase = supabase;
    req.user = data.user;
    next();
  } catch (err) {
    return res.status(500).json({ error: err?.message || "Failed to verify Supabase session." });
  }
}

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    geminiConfigured: Boolean(SERVER_GEMINI_KEY),
    supabaseConfigured: Boolean(SERVER_SUPABASE_URL && SERVER_SUPABASE_ANON_KEY),
  });
});

app.get("/api/config", (_req, res) => {
  res.json({
    supabaseUrl: SERVER_SUPABASE_URL,
    supabaseAnonKey: SERVER_SUPABASE_ANON_KEY,
    geminiConfigured: Boolean(SERVER_GEMINI_KEY),
    supabaseConfigured: Boolean(SERVER_SUPABASE_URL && SERVER_SUPABASE_ANON_KEY),
  });
});

app.post("/api/chat", requireAuthenticatedUser, async (req, res) => {
  const apiKey = SERVER_GEMINI_KEY || String(req.headers["x-gemini-api-key"] || "").trim();
  if (!apiKey) {
    return res.status(400).json({
      error: "Gemini API key is not configured. Add GEMINI_API_KEY in .env or enter it in Settings.",
    });
  }

  const { contents, studentClass, medium, syllabus } = req.body || {};
  if (!Array.isArray(contents) || contents.length === 0) {
    return res.status(400).json({ error: "Request must include a non-empty contents array." });
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const systemInstruction = buildSystemInstruction(studentClass, medium, syllabus);

    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents,
      config: {
        systemInstruction,
        temperature: 0.4,
      },
    });

    const reply =
      response?.text?.trim() ||
      "I couldn't generate a response for that. Please try asking again or rephrasing.";

    res.json({ reply });
  } catch (err) {
    const status = Number(err?.status) || 500;
    res.status(status >= 400 && status < 600 ? status : 500).json({
      error: err?.message || "Gemini request failed.",
    });
  }
});

// Supabase Persistence Routes (gracefully fall back if schema.sql has not been run yet)
app.get("/api/profile", requireAuthenticatedUser, async (req, res) => {
  try {
    const { data, error } = await req.supabase
      .from("student_profiles")
      .select("student_class, medium, syllabus, updated_at")
      .eq("user_id", req.user.id)
      .maybeSingle();

    if (error) {
      if (isMissingSchemaError(error)) {
        return res.json({ profile: null, persistenceAvailable: false });
      }
      return res.status(500).json({ error: error.message });
    }

    res.json({ profile: data || null, persistenceAvailable: true });
  } catch (err) {
    res.status(500).json({ error: err?.message || "Failed to load profile." });
  }
});

app.put("/api/profile", requireAuthenticatedUser, async (req, res) => {
  const { studentClass, medium, syllabus } = req.body || {};
  if (!studentClass || !medium || !syllabus) {
    return res.status(400).json({ error: "studentClass, medium, and syllabus are required." });
  }

  try {
    const { data, error } = await req.supabase
      .from("student_profiles")
      .upsert(
        {
          user_id: req.user.id,
          student_class: studentClass,
          medium,
          syllabus,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      )
      .select("student_class, medium, syllabus, updated_at")
      .single();

    if (error) {
      if (isMissingSchemaError(error)) {
        return res.json({ profile: null, persistenceAvailable: false });
      }
      return res.status(500).json({ error: error.message });
    }

    res.json({ profile: data, persistenceAvailable: true });
  } catch (err) {
    res.status(500).json({ error: err?.message || "Failed to save profile." });
  }
});

app.get("/api/messages", requireAuthenticatedUser, async (req, res) => {
  try {
    const { data, error } = await req.supabase
      .from("study_messages")
      .select("id, role, content, has_image, rating, student_class, medium, syllabus, created_at")
      .eq("user_id", req.user.id)
      .order("created_at", { ascending: true })
      .limit(100);

    if (error) {
      if (isMissingSchemaError(error)) {
        return res.json({ messages: [], persistenceAvailable: false });
      }
      return res.status(500).json({ error: error.message });
    }

    res.json({ messages: data || [], persistenceAvailable: true });
  } catch (err) {
    res.status(500).json({ error: err?.message || "Failed to fetch messages." });
  }
});

app.post("/api/messages", requireAuthenticatedUser, async (req, res) => {
  const { userText, modelText, hasImage, studentClass, medium, syllabus } = req.body || {};
  if (!userText || !modelText) {
    return res.status(400).json({ error: "userText and modelText are required." });
  }

  try {
    const rows = [
      {
        user_id: req.user.id,
        role: "user",
        content: userText,
        has_image: Boolean(hasImage),
        student_class: studentClass || null,
        medium: medium || null,
        syllabus: syllabus || null,
      },
      {
        user_id: req.user.id,
        role: "model",
        content: modelText,
        has_image: false,
        student_class: studentClass || null,
        medium: medium || null,
        syllabus: syllabus || null,
      },
    ];

    const { data, error } = await req.supabase
      .from("study_messages")
      .insert(rows)
      .select("id, role");

    if (error) {
      if (isMissingSchemaError(error)) {
        return res.json({ saved: false, persistenceAvailable: false });
      }
      return res.status(500).json({ error: error.message });
    }

    const modelRow = (data || []).find((r) => r.role === "model");
    res.json({ saved: true, modelMessageId: modelRow?.id || null, persistenceAvailable: true });
  } catch (err) {
    res.status(500).json({ error: err?.message || "Failed to save messages." });
  }
});

app.patch("/api/messages/:id", requireAuthenticatedUser, async (req, res) => {
  const { id } = req.params;
  const { rating, content } = req.body || {};
  const updates = {};

  if (rating !== undefined) updates.rating = rating;
  if (typeof content === "string") updates.content = content;

  if (Object.keys(updates).length === 0) {
    return res.status(400).json({ error: "No valid fields to update." });
  }

  try {
    const { error } = await req.supabase
      .from("study_messages")
      .update(updates)
      .eq("id", id)
      .eq("user_id", req.user.id);

    if (error) {
      if (isMissingSchemaError(error)) {
        return res.json({ updated: false, persistenceAvailable: false });
      }
      return res.status(500).json({ error: error.message });
    }

    res.json({ updated: true, persistenceAvailable: true });
  } catch (err) {
    res.status(500).json({ error: err?.message || "Failed to update message." });
  }
});

app.delete("/api/messages", requireAuthenticatedUser, async (req, res) => {
  try {
    const { error } = await req.supabase
      .from("study_messages")
      .delete()
      .eq("user_id", req.user.id);

    if (error) {
      if (isMissingSchemaError(error)) {
        return res.json({ cleared: false, persistenceAvailable: false });
      }
      return res.status(500).json({ error: error.message });
    }

    res.json({ cleared: true, persistenceAvailable: true });
  } catch (err) {
    res.status(500).json({ error: err?.message || "Failed to clear messages." });
  }
});

app.post("/api/video-lessons", requireAuthenticatedUser, async (req, res) => {
  const apiKey = SERVER_GEMINI_KEY || String(req.headers["x-gemini-api-key"] || "").trim();
  const {
    question = "",
    explanation = "",
    studentClass = "Class 9",
    medium = "English Medium",
    syllabus = "CBSE/NCERT",
  } = req.body || {};

  if (!apiKey) {
    return res.status(400).json({
      error: "Gemini API key is not configured. Add GEMINI_API_KEY in .env or Settings.",
    });
  }

  const prompt = `You are a curriculum curator for a student study app.
Student Profile:
- Class: ${studentClass}
- Medium: ${medium}
- Syllabus: ${syllabus}

Student Question: ${question || "General concept review"}
Current Explanation Excerpt: ${String(explanation).slice(0, 700)}

Return a JSON object with a "lessons" array containing exactly 3 focused, distraction-free educational video lesson topics aligned with ${studentClass} (${syllabus}, ${medium}).
Each lesson object must have:
- "title": concise lesson title
- "chapter": subject/chapter name
- "duration": short estimated duration like "3 min" or "5 min"
- "whyHelpful": one concise sentence explaining what the student will master
- "miniLessonSteps": array of 3 or 4 short step-by-step teaching lines (including any key formula if applicable) that can be narrated in an interactive whiteboard slide player
- "searchQuery": a clean educational search phrase for ${studentClass} ${syllabus} ${medium}`;

  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: GEMINI_MODEL,
      contents: prompt,
      config: {
        temperature: 0.3,
        responseMimeType: "application/json",
      },
    });

    const rawText = (response?.text || "").trim();
    const cleaned = rawText.replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
    const parsed = JSON.parse(cleaned);
    const lessons = Array.isArray(parsed?.lessons) ? parsed.lessons.slice(0, 4) : [];
    res.json({ lessons });
  } catch (err) {
    const status = Number(err?.status) || 500;
    res.status(status >= 400 && status < 600 ? status : 500).json({
      error: err?.message || "Failed to load related video lessons.",
    });
  }
});

app.get("*", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, () => {
  console.log(`Study Buddy backend running on http://localhost:${PORT}`);
});
