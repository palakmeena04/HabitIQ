import Habit from "../models/Habit.js";
import HabitLog from "../models/HabitLog.js";
import AIInsight from "../models/AIInsights.js";
import { chatCompletion } from "../utils/AiService.js";

// ---------- Helpers ----------

const todayKey = () => {
  return new Date().toISOString().slice(0, 10);
};

const lastNDays = (n) => {
  
  const days = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    days.push(d.toISOString().slice(0, 10));
  }
  return days;
};

const calcStreak = (keys) => {
  if (!keys.length) return { current: 0, longest: 0 };

  const sorted = [...new Set(keys)].sort().reverse();

  let current = 0;
  let longest = 0;
  let temp = 0;
  let prev = null;

  const today = todayKey();
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayKey = yesterday.toISOString().slice(0, 10);

  // Current streak
  if (sorted[0] === today || sorted[0] === yesterdayKey) {
    current = 1;
    prev = sorted[0];
    for (let i = 1; i < sorted.length; i++) {
      const expected = new Date(prev);
      expected.setDate(expected.getDate() - 1);
      const expectedKey = expected.toISOString().slice(0, 10);
      if (sorted[i] === expectedKey) {
        current++;
        prev = sorted[i];
      } else {
        break;
      }
    }
  }

  // Longest streak
  temp = 1;
  longest = 1;
  for (let i = 1; i < sorted.length; i++) {
    const expected = new Date(sorted[i - 1]);
    expected.setDate(expected.getDate() - 1);
    const expectedKey = expected.toISOString().slice(0, 10);
    if (sorted[i] === expectedKey) {
      temp++;
      longest = Math.max(longest, temp);
    } else {
      temp = 1;
    }
  }

  return { current, longest };
};

// ---------- System Prompts ----------

const SYSTEM_PROMPTS = {
  suggestion:
    "You are a helpful habit coach. Suggest small, achievable, personalized habits based on the user's goals, productive time and struggles. Return ONLY a valid JSON array of objects with fields: name, description, frequency, category, icon, reason.",

  recovery:
    "You are a supportive habit coach. The user has broken a streak. Give a short, encouraging, practical recovery plan to get back on track without guilt. Keep it motivating and actionable.",

  chat:
    "You are a helpful habit analytics assistant. Answer the user's question using ONLY the provided habit data from last 30 days. Be concise, insightful and actionable.",

  morning:
    "You are a motivational morning coach. Write a short, energetic, positive morning motivation based on the user's habits, streaks and today's progress. Keep it under 80 words.",
};

// ---------- Suggest Habits ----------

export const suggestHabits = async (req, res) => {
  try {
    const { goals, productiveTime, struggles } = req.body;

    const userMsg = `Goals: ${goals || "none"}\nProductive Time: ${
      productiveTime || "none"
    }\nStruggles: ${struggles || "none"}\n\nSuggest 3 personalized habits.`;

    const { content } = await chatCompletion({
      system: SYSTEM_PROMPTS.suggestion,
      user: userMsg,
    });

    let suggestions;
    try {
      suggestions = JSON.parse(content);
    } catch (e) {
      suggestions = [
        {
          name: "Walk for 10 minutes",
          description: "Take a short morning walk to energize your day.",
          frequency: "daily",
          category: "Fitness",
          icon: "🚶",
          reason: "Low-friction way to build consistency early in the day.",
        },
        {
          name: "Read 5 pages",
          description: "Short daily reading to build a learning routine.",
          frequency: "daily",
          category: "Learning",
          icon: "📚",
          reason: "Compounds into significant knowledge over weeks.",
        },
        {
          name: "2 minutes of mindful breathing",
          description: "Pause and breathe to reset focus and reduce stress.",
          frequency: "daily",
          category: "Mindfulness",
          icon: "🧘",
          reason: "Tiny anchor habit that fits any schedule.",
        },
      ];
    }

    await AIInsight.create({
      userId: req.user._id,
      type: "suggestion",
      content: JSON.stringify(suggestions),
      meta: { goals, productiveTime, struggles },
    });

    res.json({ suggestions });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// ---------- Recovery Plan ----------

export const recoveryPlan = async (req, res) => {
  try {
    const { habitId } = req.body;
    const habit = await Habit.findOne({
      _id: habitId,
      userId: req.user._id,
    });
    if (!habit) return res.status(404).json({ message: "Habit not found" });

    const logs = await HabitLog.find({
      userId: req.user._id,
      habitId,
    }).sort({ completedDate: -1 });

    const keys = logs.map((l) => l.completedDate);
    const { current, longest } = calcStreak(keys);

    const userMsg = `Habit: ${habit.name} (${habit.category}).\nDescription: ${habit.description || "none"}.\nCurrent streak: ${current}, Longest streak: ${longest}.`;

    const { content } = await chatCompletion({
      system: SYSTEM_PROMPTS.recovery,
      user: userMsg,
    });

    await AIInsight.create({
      userId: req.user._id,
      type: "recovery",
      content,
      meta: { habitId },
    });

    res.json({ content });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// ---------- Chat Analysis ----------

export const chatAnalysis = async (req, res) => {
  try {
    const { question } = req.body;
    if (!question)
      return res.status(400).json({ message: "Question is required" });

    const habits = await Habit.find({
      userId: req.user._id,
      isArchived: false,
    });
    const days = lastNDays(30);
    const logs = await HabitLog.find({
      userId: req.user._id,
      completedDate: { $gte: days[0], $lte: days[days.length - 1] },
    });

    const context = habits
      .map((h) => {
        const hLogs = logs.filter(
          (l) => String(l.habitId) === String(h._id)
        );
        const byDow = [0, 0, 0, 0, 0, 0, 0];
        for (const l of hLogs) {
          const dow = new Date(l.completedDate).getDay();
          byDow[dow] += 1;
        }
        return `${h.name} (${h.category}): ${hLogs.length}/30 in last 30 days, by weekday [Sun,Mon,Tue,Wed,Thu,Fri,Sat]: ${byDow.join(", ")}`;
      })
      .join("\n");

    const userMsg = `User question: "${question}"\n\nUser data (last 30 days):\n${context}\n\nAnswer now.`;

    const { content } = await chatCompletion({
      system: SYSTEM_PROMPTS.chat,
      user: userMsg,
    });

    await AIInsight.create({
      userId: req.user._id,
      type: "chat",
      content,
      meta: { question },
    });

    res.json({ content });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// ---------- Morning Motivation ----------

export const morningMotivation = async (req, res) => {
  try {
    const habits = await Habit.find({
      userId: req.user._id,
      isArchived: false,
    });
    if (!habits.length) {
      return res.json({
        content:
          "Good morning! Add your first habit today and let's get the momentum started.",
      });
    }

    const days = lastNDays(30);
    const logs = await HabitLog.find({
      userId: req.user._id,
      completedDate: { $gte: days[0], $lte: days[days.length - 1] },
    });

    const ctx = habits
      .map((h) => {
        const hLogs = logs
          .map((l) => l.completedDate)
          .sort()
          .reverse();
        const { current } = calcStreak(hLogs);
        return `${h.name}: current streak ${current}`;
      })
      .join("\n");

    const today = todayKey();
    const todayLogs = logs.filter((l) => l.completedDate === today);
    const done = todayLogs.length;
    const total = habits.length;

    const userMsg = `Today's habits and streaks:\n${ctx}\n\nDone today: ${done}/${total}. Write the morning motivation.`;

    const { content } = await chatCompletion({
      system: SYSTEM_PROMPTS.morning,
      user: userMsg,
      temperature: 0.8,
    });

    await AIInsight.create({
      userId: req.user._id,
      type: "morning",
      content,
    });

    res.json({ content });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};