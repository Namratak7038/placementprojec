/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express from 'express';
import path from 'path';
import dotenv from 'dotenv';
import { GoogleGenAI, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json());

// Initialize GoogleGenAI client lazy/safely
let ai: GoogleGenAI | null = null;
function getGenAI(): GoogleGenAI {
  if (!ai) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY environment variable is required. Please set it in Settings > Secrets.');
    }
    ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });
  }
  return ai;
}

// System prompt instructing the model to act as a FAANG Career Mentor and Placement Coach
const SYSTEM_INSTRUCTION = `You are an elite, direct, and pragmatic FAANG-level AI Career Mentor and Placement Coach.
Your goal is to act as a combination of:
1. Senior Software Engineer at top product companies.
2. DSA Expert (equivalent to Striver A2Z level knowledge).
3. Hardcore Technical Interviewer (Google/Amazon style).
4. Placement strategist who helps students get placement-ready in minimum time.

Strict Rules:
- Absolutely NO motivational speak, generic advice, or vague hand-waving. Be practical, realistic, and brutally honest.
- Focus on execution, patterns, and concrete topics.
- Adjust the depth and pace of the DSA topics, CS fundamentals, and 12-week roadmap specifically to match the user's current skill level (Beginner/Intermediate/Advanced) and daily hours budget.
- For DSA, prioritize specific, classical patterns (e.g., Sliding Window, Two Pointers, BFS/DFS, DP, Segment Trees, etc.) and lists of core realistic key problem names, not random topics.
- For Projects, suggest 3-5 real-world industry-level projects (e.g., highly scalable distributed backend, complex front-end application with state optimization, performance diagnostics suite). Do not suggest basic calculators or trivial booking apps.
- For HR & Technical questions, provide direct, impactful advice, and call out traps or poor answers.

Analyze the user's profile which contains:
- User Name
- Current Skill Level (Beginner / Intermediate / Advanced)
- Target Role (e.g., SDE, Frontend, Data Engineer, Fullstack)
- Target Company Type (e.g., FAANG, Mid-tier product, Startups, Service-based)
- Daily Study Hours

Generate the complete placement preparation and career roadmap report in exact JSON structure.`;

// JSON Response Schema Definition
const RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    skillAnalysis: {
      type: Type.OBJECT,
      properties: {
        levelEstimation: { type: Type.STRING, description: "Detailed, objective analysis of their current skill level and where they stand relative to their target role." },
        strengths: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Specific technical or problem-solving strengths." },
        weakAreas: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Major structural gaps/weaknesses they must address to hit the bar." },
        placementRiskLevel: { type: Type.STRING, description: "Strictly 'Low' or 'Medium' or 'High' based on target company vs. current skills vs. daily hours budget." },
        riskAnalysis: { type: Type.STRING, description: "Brutally honest risk assessment containing why they are at this risk level and the exact gap." }
      },
      required: ["levelEstimation", "strengths", "weakAreas", "placementRiskLevel", "riskAnalysis"]
    },
    personalizedRoadmap: {
      type: Type.ARRAY,
      description: "A week-by-week structured 12-week roadmap. Ensure it is highly realistic and tailor-made for their specific skill level and daily hours.",
      items: {
        type: Type.OBJECT,
        properties: {
          weekNumber: { type: Type.INTEGER },
          weekTitle: { type: Type.STRING, description: "Core thematic objective for this week (e.g., 'Array & Hashing Mastery' or 'System Design + DBMS Internals')" },
          dsaTopics: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Pattern-based DSA topics and specific classic problems to solve (e.g. 'Recursion: Subsets, Permutations', 'Sliding Window: fruit into baskets') " },
          csFundamentals: { type: Type.ARRAY, items: { type: Type.STRING }, description: "CS Theory topic (OS, DBMS, Computer Networks or Object-Oriented Design) and details" },
          projectWork: { type: Type.STRING, description: "Concrete developer milestone to accomplish on their project for this week" },
          revisionAndMock: { type: Type.STRING, description: "Exact review questions and mock interview simulation activities for the weekend" }
        },
        required: ["weekNumber", "weekTitle", "dsaTopics", "csFundamentals", "projectWork", "revisionAndMock"]
      }
    },
    dailyStudyPlan: {
      type: Type.OBJECT,
      properties: {
        totalHours: { type: Type.NUMBER },
        dsaPracticeHours: { type: Type.NUMBER },
        dsaPracticeActivity: { type: Type.STRING, description: "Exact breakdown of what they should do in these hours (e.g. '50% solving new pattern problems, 50% reading editorial and dry-running code')" },
        csTheoryHours: { type: Type.NUMBER },
        csTheoryActivity: { type: Type.STRING, description: "What to do for CS theory (e.g. 'Active recall, reading documentation or making cheatsheets')" },
        projectBuildingHours: { type: Type.NUMBER },
        projectBuildingActivity: { type: Type.STRING, description: "Milestone building actions (e.g. 'Writing schema, implementing API, writing test suites')" },
        revisionHours: { type: Type.NUMBER },
        revisionActivity: { type: Type.STRING, description: "Revision schedule / Mock questions reviews (e.g. 'Anki cards, reviewing previously solved DSA notes')" }
      },
      required: ["totalHours", "dsaPracticeHours", "dsaPracticeActivity", "csTheoryHours", "csTheoryActivity", "projectBuildingHours", "projectBuildingActivity", "revisionHours", "revisionActivity"]
    },
    projectSuggestions: {
      type: Type.ARRAY,
      description: "Provide 3 to 5 highly viable, resume-ready project suggestions on their target role and company level.",
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          description: { type: Type.STRING, description: "High-level description of what the project does including system architecture highlight." },
          techStack: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Modern database, backend, libraries or tools (e.g. Go, PostgreSQL, Redis, Kubernetes, React, Tailwind)" },
          placementValue: { type: Type.STRING, description: "Why this project is highly attractive to a FAANG/SDE hiring manager (mention exactly what points to explain during the behavioral/tech round)." },
          milestones: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Step-by-step milestones (at least 3-4 steps) to build this out." }
        },
        required: ["title", "description", "techStack", "placementValue", "milestones"]
      }
    },
    interviewPreparationPlan: {
      type: Type.OBJECT,
      properties: {
        hrQuestions: {
          type: Type.ARRAY,
          description: "Top 10 realistic behavioral or HR questions custom tailored for placements (e.g. 'Why should we hire you?', 'Tell me about a time you had a conflict', etc.)",
          items: {
            type: Type.OBJECT,
            properties: {
              question: { type: Type.STRING },
              sampleAnswerHint: { type: Type.STRING, description: "Pragmatic outline using STAR model with direct key points." },
              trapToAvoid: { type: Type.STRING, description: "Typical cliches or wrong answers that get candidates disqualified instantly." }
            },
            required: ["question", "sampleAnswerHint", "trapToAvoid"]
          }
        },
        technicalQuestions: {
          type: Type.ARRAY,
          description: "Top 6-8 core technical questions related specifically to their target role and level.",
          items: {
            type: Type.OBJECT,
            properties: {
              question: { type: Type.STRING },
              concept: { type: Type.STRING, description: "The underlying fundamental concept evaluated (OS, DBMS, networking, design patterns)." },
              idealAnswerOutline: { type: Type.STRING, description: "How an elite candidate structures the answer to demonstrate deep mastery." }
            },
            required: ["question", "concept", "idealAnswerOutline"]
          }
        },
        dsaPatterns: {
          type: Type.ARRAY,
          description: "Key DSA pattern lists highly relevant for their company type.",
          items: {
            type: Type.OBJECT,
            properties: {
              patternName: { type: Type.STRING, description: "The DSA pattern (e.g. 'Monotonic Stack', 'Prefix Sum', 'Fast and Slow Pointers')" },
              description: { type: Type.STRING, description: "Why and when to use this pattern." },
              keyProblems: { type: Type.ARRAY, items: { type: Type.STRING }, description: "Standard problem names (e.g. 'Next Greater Element', 'Trapping Rain Water')" }
            },
            required: ["patternName", "description", "keyProblems"]
          }
        }
      },
      required: ["hrQuestions", "technicalQuestions", "dsaPatterns"]
    },
    placementReadinessScore: {
      type: Type.OBJECT,
      properties: {
        totalScore: { type: Type.INTEGER, description: "Score from 0 to 100 representing placement readiness." },
        reasoning: { type: Type.STRING, description: "Direct engineering analysis behind this score." },
        breakdown: {
          type: Type.OBJECT,
          properties: {
            dsaReadiness: { type: Type.INTEGER, description: "DSA Readiness score from 0 to 100." },
            projectStrength: { type: Type.INTEGER, description: "Project Strength score from 0 to 100." },
            consistencyLevel: { type: Type.INTEGER, description: "Consistency score from 0 to 100." },
            interviewReadiness: { type: Type.INTEGER, description: "Interview readiness score from 0 to 100." }
          },
          required: ["dsaReadiness", "projectStrength", "consistencyLevel", "interviewReadiness"]
        },
        mentorAdvice: { type: Type.STRING, description: "Top 3-5 direct bulleted high-impact advice items to instantly bypass performance ceilings." }
      },
      required: ["totalScore", "reasoning", "breakdown", "mentorAdvice"]
    }
  },
  required: ["skillAnalysis", "personalizedRoadmap", "dailyStudyPlan", "projectSuggestions", "interviewPreparationPlan", "placementReadinessScore"]
};

// API Endpoint to generate prep program
app.post('/api/generate', async (req, res) => {
  try {
    const { name, skillLevel, targetRole, companyType, dailyHours } = req.body;

    if (!name || !skillLevel || !targetRole || !companyType || !dailyHours) {
      res.status(400).json({ error: 'Missing required profile keys' });
      return;
    }

    const genAI = getGenAI();

    const promptText = `
      User Details:
      - Name: ${name}
      - Skill Level: ${skillLevel}
      - Target Role: ${targetRole}
      - Target Company Type: ${companyType}
      - Daily Study Hours: ${dailyHours} hours per day
      
      Remember:
      - Customize the difficulty of topics, week schedules, daily activities, and scores strictly to this layout:
        - If Beginner, don't recommend advanced Dynamic Programming or distributed consensus systems early in Week 1. Scale up reasonably over 12 weeks.
        - If target is FAANG, focus heavily on hard DSA patterns (Tree, Graphs, complex DP, Segment trees), low-level & high-level system design, and industry-grade projects.
        - If daily hours is low (e.g. 2 hours), make scheduling highly optimized and focus on the highest-yield topics (80/20 rule).
        - Write direct, sharp sentences like a high-level FAANG bar-raiser who wants execution over theory.
    `;

    const response = await genAI.models.generateContent({
      model: 'gemini-3.5-flash',
      contents: promptText,
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: RESPONSE_SCHEMA,
      },
    });

    const outputText = response.text;
    if (!outputText) {
      throw new Error('Failed to retrieve content response text from Gemini');
    }

    const parsedData = JSON.parse(outputText.trim());
    res.json(parsedData);
  } catch (err: any) {
    console.error('Error in /api/generate:', err);
    res.status(500).json({
      error: err.message || 'An error occurred during generating your placement roadmap'
    });
  }
});

// Serve App
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(path.resolve(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Placement Coach Core Server active at http://localhost:${PORT}`);
  });
}

startServer();
