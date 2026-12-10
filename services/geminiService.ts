
import { GoogleGenAI, ThinkingLevel, Type } from "@google/genai";
import type { GroundingSource, Character, ResearchResult, StoryLength, StoryGenerationResult, StoryModel, SceneMetadata } from '../types';

export const normalizeLineBreaks = (text: string | null | undefined): string => {
  if (!text) return '';
  return text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
};

export const resolveModelName = (modelName: string): StoryModel => {
  const model = modelName.trim().toLowerCase();
  if (model === 'gemini-4-carbon' || model.includes('carbon')) {
    return 'gemini-4-carbon';
  }
  if (model === 'gemini-4-argon' || model.includes('argon')) {
    return 'gemini-4-argon';
  }
  if (model === 'gemini-4-neon' || model.includes('neon') || model.includes('pro') || model.includes('3.1-pro') || model.includes('2.5-pro')) {
    return 'gemini-4-neon';
  }
  if (model === 'gemini-3.5-flash-lite' || model.includes('lite')) {
    return 'gemini-3.5-flash-lite';
  }
  return 'gemini-4-hydrogen';
};

const getThinkingConfig = (model: StoryModel, thinkingBudget: number): { thinkingLevel: ThinkingLevel } => {
  if (model === 'gemini-3.5-flash-lite') {
    if (thinkingBudget <= 0) return { thinkingLevel: ThinkingLevel.MINIMAL };
    if (thinkingBudget <= 1024) return { thinkingLevel: ThinkingLevel.LOW };
    if (thinkingBudget <= 2048) return { thinkingLevel: ThinkingLevel.MEDIUM };
    return { thinkingLevel: ThinkingLevel.HIGH };
  }

  if (thinkingBudget <= 1024) return { thinkingLevel: ThinkingLevel.LOW };
  if (thinkingBudget <= 2048) return { thinkingLevel: ThinkingLevel.MEDIUM };
  if (thinkingBudget >= 4096 && (model === 'gemini-4-hydrogen' || model === 'gemini-4-neon')) {
    return { thinkingLevel: ThinkingLevel.XHIGH };
  }
  return { thinkingLevel: ThinkingLevel.HIGH };
};

async function retryWithBackoff<T>(fn: () => Promise<T>, retries = 3, delay = 1000): Promise<T> {
  try {
    return await fn();
  } catch (error: any) {
    const errorStr = String(error?.message || error?.status || error || "");
    const isRateLimit = errorStr.includes("429") || errorStr.toLowerCase().includes("quota") || errorStr.toLowerCase().includes("resource_exhausted") || errorStr.toLowerCase().includes("exceeded");
    if (isRateLimit && retries > 0) {
      console.warn(`Gemini API 429 detected, retrying in ${delay}ms... (${retries} retries left)`);
      await new Promise(resolve => setTimeout(resolve, delay));
      return retryWithBackoff(fn, retries - 1, delay * 1.5);
    }
    throw error;
  }
}

export const researchWithGoogle = async (apiKey: string, prompt: string, type: 'source' | 'character' = 'source'): Promise<ResearchResult> => {
    const ai = new GoogleGenAI({ apiKey });

    const focusInstruction = type === 'source'
        ? "物語の核心（プロット、世界観、独自の用語や設定）に絞る。"
        : "キャラクターの詳細（性格、口調、行動原理、動機、過去の経歴、トラウマや重要な出来事）に絞る。世界観やあらすじの解説は、キャラクターの理解に必須な場合を除き省略する。";

    const response = await retryWithBackoff(() => ai.models.generateContent({
        model: "gemini-4-hydrogen",
        contents: `あなたは情報を要約するAIです。後続のAIが直接読み込むことを想定し、以下の指示に従ってトピックを要約してください。
# 指示
- ${focusInstruction}
- 箇条書きで事実のみを記述する。
- 「以下は～に関する情報です」のような前置きや、解説、結びの言葉は一切含めない。
- 出力は箇条書きから始めること。

# トピック
"${prompt}"`,
        config: {
            tools: [{ googleSearch: {} }],
        },
    }));

    const sources: GroundingSource[] = response.candidates?.[0]?.groundingMetadata?.groundingChunks
        ?.map((chunk: any) => ({
            uri: chunk.web?.uri,
            title: chunk.web?.title,
        }))
        .filter((source: GroundingSource) => source.uri && source.title) || [];
    
    const uniqueSources = Array.from(new Map(sources.map(item => [item.uri, item])).values());

    return { text: normalizeLineBreaks(response.text), sources: uniqueSources };
};

export const fleshOutCharacter = async (
  apiKey: string,
  characterInfo: Partial<Character>,
  researchText: string | null
): Promise<Partial<Pick<Character, 'personality' | 'ability'>>> => {
  const ai = new GoogleGenAI({ apiKey });
  const prompt = `下記情報および参考情報に基づき、キャラクターの性格（口調、癖、人間関係、行動原理、特徴的な話し方など）と能力（特技、得意なこと、魔法、特殊スキル、日常の趣味など）を詳細かつ魅力的に肉付け・具体化せよ。

# 入力情報
- 名前: ${characterInfo.name || '指定なし'}
- 性別: ${characterInfo.gender || '指定なし'}
- 年齢: ${characterInfo.age || '指定なし'}

# 参考情報
${researchText || 'なし'}

# 指針
- 二次創作（ファンフィクション）や創作作品のファンを納得させるような、納得感と解釈一致度の高い設定を模索する。
- 口調や一人称・二人称の特徴、特定の相手に対する態度なども具体例（口調サンプルなど）を交えて明記する。
- 性格の矛盾をなくし、物語で起承転結を創り出しやすい明確なパーソナリティにする。
`;

  const response = await retryWithBackoff(() => ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          personality: {
            type: Type.STRING,
            description: "キャラクターの性格、口調・一人称の特徴（例：「〜だぞ」「〜ですね」などの語尾や独自の口癖）、行動指針を詳細に記述したもの。",
          },
          ability: {
            type: Type.STRING,
            description: "特殊能力、特技、身体能力、あるいは際立った日常の得意分野について具体的に記述したもの。",
          },
        },
        required: ['personality', 'ability']
      },
    },
  }));

  try {
    const jsonStr = response.text.trim();
    const parsed = JSON.parse(jsonStr);
    return {
      personality: normalizeLineBreaks(parsed.personality),
      ability: normalizeLineBreaks(parsed.ability),
    };
  } catch (e) {
    console.error("Failed to parse character flesh out response:", e);
    return {};
  }
};


const buildStoryPrompt = (
    storyDirection: string,
    storyLength: StoryLength,
    characters: Character[],
    researchSource: ResearchResult | null,
    researchCharacter1: ResearchResult | null,
    researchCharacter2: ResearchResult | null,
    history: string[],
    historyLookbackCount: number,
    userDirective?: string,
    isRetry?: boolean,
    latestMetadata?: SceneMetadata | null
) => {
    const lengthMap = {
        short: 250,
        normal: 500,
        long: 800,
    };
    
    // Compress character details
    const charactersDetails = characters.map(c => {
        const details = [];
        if (c.freeText) details.push(`自由記述: ${c.freeText}`);
        if (c.personality) details.push(`性格: ${c.personality}`);
        if (c.ability) details.push(`能力: ${c.ability}`);
        return `- ${c.name}: ${details.join('; ')}`;
    }).join('\n');

    // To prevent hitting API quota limits, only send the last segments of the story history.
    const recentHistory = history.length > historyLookbackCount ? history.slice(-historyLookbackCount) : history;

    // A more concise system prompt
    let fullPrompt = `プロの小説家として物語を執筆。視点については、原則として主人公(私)の一人称視点を使用してください（ただし、設定の「方向性」や「指示」などで三人称視点等、異なる視点や記述方法が指定または明示されている場合は、その指定を優先してください）。
文字数は約${lengthMap[storyLength]}文字。描写は登場人物の変化を反映させること。

# ルール
- 続きの物語を執筆する前に、必ず「これまでの物語」の流れを一貫して連続的に確認してください。これまでの出来事や登場人物の言動、各種設定、状況などとまったく「矛盾」がないこと、および同一・または酷似した表現や展開、同じセリフ、説明などが不自然に「重複」して繰り返したりループしたりしないことを徹底的に検証した上で、文脈が自然に繋がるように続きの物語を執筆してください。
- 物語の本文には、読みやすさを向上させるため、必ず改行を適宜含めてください。段落と段落の間には空行を一つ入れてください。<br>などのHTMLタグは絶対に使用せず、通常の改行（プレーンテキスト）のみで表現してください。
- 文章の結びは推量形を避け、読者が次の展開を想定できるような説明的な語りは避けること。
- 「二人の物語はまだ始まったばかりだ」「私たちは歩み始めた」「〜を感じたのだった」といった、章やシーン全体の完結を思わせる余計なメタ的要約や説明、モノローグを文章の結びには絶対に含まないでください。場面途中のセリフや具体的な行動、情景描写などでごく自然に余韻を持たせ、続きを紡ぎやすい形で締めくくってください。
- 物語が続くように締めくくる。

# 設定
## 方向性
${storyDirection || "指定なし"}

## 登場人物
${charactersDetails || "指定なし"}`;

    if (latestMetadata) {
        fullPrompt += `

## 最新の状況（トークン節約のため、最新の状況のみを提示しています）
- 場所: ${latestMetadata.location || '（未特定・前回の流れを汲む）'}
- 時間帯: ${latestMetadata.timeframe || '（未特定・前回の流れを汲む）'}
- 同席しているキャラクター: ${latestMetadata.characters && latestMetadata.characters.length > 0 ? latestMetadata.characters.join(', ') : '（特になし）'}`;
    }

    fullPrompt += `

## 参考情報(原作・世界観)
${researchSource?.text || "なし"}

## 参考情報(キャラ1詳細)
${researchCharacter1?.text || "なし"}

## 参考情報(キャラ2詳細)
${researchCharacter2?.text || "なし"}

# これまでの物語
${recentHistory.join('\n\n') || "物語はここから始まります。"}
`;

    if (userDirective) {
        fullPrompt += `

# 次に書くべき場面
「これまでの物語」の直後の場面として、以下の「指示」で示された出来事を詳細に描写してください。
## 指示
${userDirective}`;
    } else {
        fullPrompt += `

# 次に書くべき場面
「これまでの物語」の続きを、設定と矛盾なく自然な流れで執筆してください。`;
    }

    if (isRetry) {
        fullPrompt += `

# 追加指示
重要：直前の試みでは、AIの安全基準などが原因で空の応答が返されました。この問題を回避するため、展開を少し変え、より穏当で創造的な表現を用いて物語を執筆してください。`;
    }

    return fullPrompt;
}

export const continueStory = async (
  apiKey: string,
  storyDirection: string,
  storyLength: StoryLength,
  characters: Character[],
  researchSource: ResearchResult | null,
  researchCharacter1: ResearchResult | null,
  researchCharacter2: ResearchResult | null,
  history: string[],
  userDirective: string,
  modelName: StoryModel,
  historyLookbackCount: number,
  thinkingBudget: number,
  isRetry?: boolean,
  latestMetadata?: SceneMetadata | null
): Promise<StoryGenerationResult> => {
  const ai = new GoogleGenAI({ apiKey });
  if (characters.length === 0) throw new Error("キャラクターが設定されていません。");

  const prompt = buildStoryPrompt(storyDirection, storyLength, characters, researchSource, researchCharacter1, researchCharacter2, history, historyLookbackCount, userDirective, isRetry, latestMetadata);

  const finalPrompt = prompt + `

最後に、上記の指示に従って執筆した物語の続きとして考えられる、面白そうな展開のアイデアを3つ提案してください。`;

  const config: any = {
      responseMimeType: "application/json",
      responseSchema: {
          type: Type.OBJECT,
          properties: {
              story: {
                  type: Type.STRING,
                  description: "生成された物語の地の文。"
              },
              suggestions: {
                  type: Type.ARRAY,
                  description: '3つの展開アイデアの配列',
                  items: { type: Type.STRING }
              }
          },
          required: ['story', 'suggestions']
      }
  };

  const resolvedModel = resolveModelName(modelName);
  config.thinkingConfig = getThinkingConfig(resolvedModel, thinkingBudget);

  const response = await retryWithBackoff(() => ai.models.generateContent({
    model: resolvedModel,
    contents: finalPrompt,
    config: config
  }));
  try {
    const jsonStr = response.text.trim();
    const parsed = JSON.parse(jsonStr);
    return {
      story: normalizeLineBreaks(parsed.story),
      suggestions: (parsed.suggestions || []).map((s: string) => normalizeLineBreaks(s)),
    };
  } catch (e) {
    console.error("Failed to parse continueStory response:", e);
    return { story: normalizeLineBreaks(response.text), suggestions: [] };
  }
}

export const rewriteStory = async (
  apiKey: string,
  lastSegment: string,
  rewriteInstruction: string,
  characters: Character[],
  history: string[],
  historyLookbackCount: number,
  researchSource: ResearchResult | null,
  researchCharacter1: ResearchResult | null,
  researchCharacter2: ResearchResult | null,
  modelName: StoryModel,
  thinkingBudget: number
): Promise<StoryGenerationResult> => {
  const ai = new GoogleGenAI({ apiKey });

  // Format characters
  const charactersDetails = characters.map(c => {
      const details = [];
      if (c.freeText) details.push(`自由記述: ${c.freeText}`);
      if (c.personality) details.push(`性格: ${c.personality}`);
      if (c.ability) details.push(`能力: ${c.ability}`);
      return `- ${c.name}: ${details.join('; ')}`;
  }).join('\n');

  // Format history context
  const recentHistory = history.length > historyLookbackCount ? history.slice(-historyLookbackCount) : history;

  const prompt = `プロの編集者として、以下の設定と文脈を踏まえ、指示に従って対象の文章を書き直せ。

# 設定
## 登場人物
${charactersDetails || "指定なし"}

## 参考情報(原作)
${researchSource?.text || "なし"}

## 参考情報(キャラ1)
${researchCharacter1?.text || "なし"}

## 参考情報(キャラ2)
${researchCharacter2?.text || "なし"}

# これまでの物語（文脈）
${recentHistory.join('\n\n') || "（文脈なし）"}

# 書き直す対象の文章（元の文章）
${lastSegment}

# 修正指示
${rewriteInstruction}

# ルール
- 物語の筋（プロット）は維持すること。ただし指示で変更が求められている場合は従うこと。
- キャラクターの性格や口調設定を厳守すること。
- 書き直した物語の本文には、必ず改行を適宜含めてください。段落と段落の間には空行を一つ入れてください。<br>などのHTMLタグは絶対に使用せず、通常の改行（プレーンテキスト）のみで表現してください。
- 文章の最後を、陳腐な要約や章の完結を思わせる説明的なモノローグ（例：「～と感じたのだった。」「～という未来を思い描いた。」「～への一歩を踏み出した。」など）で終わらせないこと。物語の続きへと有機的に繋がる自然な余韻を持つ描写やセリフ、行動で完結させてください。過去形（〜した、〜だった）自体は日本語の一般的な小説描写として適切に織り交ぜて構いません。
- 出力は{story: string, suggestions: string[]}のJSON形式。
`;

  const config: any = {
      responseMimeType: "application/json",
      responseSchema: {
          type: Type.OBJECT,
          properties: {
              story: {
                  type: Type.STRING,
                  description: "書き直された物語の地の文。"
              },
              suggestions: {
                  type: Type.ARRAY,
                  description: '3つの展開アイデアの配列',
                  items: { type: Type.STRING }
              }
          },
          required: ['story', 'suggestions']
      }
  };

  const resolvedModel = resolveModelName(modelName);
  config.thinkingConfig = getThinkingConfig(resolvedModel, thinkingBudget);

  const response = await retryWithBackoff(() => ai.models.generateContent({
    model: resolvedModel,
    contents: prompt,
    config: config
  }));
  
  try {
    const jsonStr = response.text.trim();
    const parsed = JSON.parse(jsonStr);
    return {
      story: normalizeLineBreaks(parsed.story),
      suggestions: (parsed.suggestions || []).map((s: string) => normalizeLineBreaks(s)),
    };
  } catch (e) {
    console.error("Failed to parse rewriteStory response:", e);
    return { story: normalizeLineBreaks(response.text), suggestions: [] };
  }
}

export const suggestNextDevelopments = async (apiKey: string, history: string[], historyLookbackCount: number): Promise<string[]> => {
  const ai = new GoogleGenAI({ apiKey });
  
  // To prevent hitting API quota limits, only send the last segments of the story history.
  const recentHistory = history.length > historyLookbackCount ? history.slice(-historyLookbackCount) : history;

  const prompt = `以下の物語の続きとなる面白そうな展開案を3つ簡潔に提案せよ。

# これまでの物語
${recentHistory.join('\n\n')}

# 提案
`;
  const response = await retryWithBackoff(() => ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          suggestions: {
            type: Type.ARRAY,
            description: '3つの展開アイデアの配列',
            items: {
              type: Type.STRING,
            },
          },
        },
        required: ['suggestions'],
      },
    },
  }));
  try {
    const jsonStr = response.text.trim();
    const parsed = JSON.parse(jsonStr);
    return ((parsed.suggestions as string[]) || []).map((s: string) => normalizeLineBreaks(s));
  } catch (e) {
    console.error("Failed to parse suggestions:", e);
    return [];
  }
};

export const extractSceneMetadata = async (
  apiKey: string,
  newStorySegment: string,
  previousMetadata: SceneMetadata | null,
  modelName: StoryModel
): Promise<SceneMetadata> => {
  const ai = new GoogleGenAI({ apiKey });
  
  const prompt = `以下の小説の最新セグメント（テキスト）を分析し、最新の「場所」 「時間帯」 「同席しているキャラクター」を抽出・推測してください。前回のメタデータも提供されますので、それを踏まえた上で、必要があれば差分を更新したり、場面が変わった（場面転換があった）場合は以前の情報を一新して全く新しい内容に書き換えてください。

# 前回のメタデータ情報
- 場所: ${previousMetadata?.location || '未特定・なし'}
- 時間帯: ${previousMetadata?.timeframe || '未特定・なし'}
- 同席しているキャラクター: ${previousMetadata?.characters && previousMetadata?.characters.length > 0 ? previousMetadata.characters.join(', ') : '未特定・なし'}

# 分析対象のテキスト
"""
${newStorySegment}
"""

# 抽出のガイドライン：
1. 「場所」 (location): 最新のテキストで物語が展開している場所を特定してください。
   - 明確な場面転換（例: 部屋から街へ移動、学校から家へ帰宅など）が起きた場合は、前回の場所を引き継がず、新しい正しい場所だけを抽出してください。
   - テキスト内で場所の言及がない、あるいは同じ場面が継続している場合は、前回の場所をそのまま引き継いでください。
2. 「時間帯」 (timeframe): 最新のテキストの時間帯（例: 「朝」「昼」「夕方」「夜」「深夜」など）を特定してください。
   - 明確な時間の経過や日を跨ぐ描写（例: 「翌朝」「日が沈み」「夜遅く」など）がある場合は、前回の時間帯から新しい時間帯に更新してください。
   - 特に時間の変化が語られておらず同じ場面である場合は、前回の時間帯を引き継いでください。
3. 「同席しているキャラクター」 (characters): 現在その場所に登場し、主人公(私)と同じ時空間を共有している、またはそのテキスト内で活動・同席している人物をリスト化してください。
   - 場面転換があり、他の場所に移動した場合は、前の場面にいたキャラクターはリセットし、新しい場所に同席しているキャラクターのみをリストします。
   - 物語の中でその場を立ち去ったり、新たに合流したりしたキャラクターを反映してください。
   - 特に出入りがない場合は、前回の同席キャラクターを引き継ぎ、最新のテキストで発言などを行っている人物がいれば追加/維持してください。

出力は、必ず以下の形式のJSONにしてください。マークダウンのコードブロックなどで装飾せず、純粋なJSONオブジェクトのみを出力してください。
{
  "location": string | null,
  "timeframe": string | null,
  "characters": string[]
}`;

  try {
    const response = await retryWithBackoff(() => ai.models.generateContent({
      model: resolveModelName(modelName),
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            location: {
              type: Type.STRING,
              description: "特定された「場所」の名前。変化がなければ前回のものを引き継ぐ。不明な場合はnull"
            },
            timeframe: {
              type: Type.STRING,
              description: "特定された「時間帯」。「朝」「昼」「夕方」「夜」「深夜」など。不明な場合はnull"
            },
            characters: {
              type: Type.ARRAY,
              description: "その場に今一緒にいるキャラクターの名前（複数いる場合は複数登録）。誰も居ない、または変わった場合は新規でリストを格納。",
              items: { type: Type.STRING }
            }
          },
          required: ['location', 'timeframe', 'characters']
        }
      }
    }));

    const jsonStr = response.text.trim();
    const parsed = JSON.parse(jsonStr);

    const cleanSpacing = (str: string | null | undefined): string | null => {
      if (!str) return null;
      let result = str.trim();
      // Remove any spaces (half or full width) between Japanese characters
      const cjkRegex = /([\u3000-\u303f\u3040-\u309f\u30a0-\u30ff\uff00-\uffef\u4e00-\u9faf])\s+([\u3000-\u303f\u3040-\u309f\u30a0-\u30ff\uff00-\uffef\u4e00-\u9faf])/g;
      result = result.replace(cjkRegex, '$1$2');
      return result.trim();
    };

    const location = cleanSpacing(parsed.location);
    const timeframe = cleanSpacing(parsed.timeframe);
    const characters = (parsed.characters || [])
      .map((c: any) => typeof c === 'string' ? cleanSpacing(c) : '')
      .filter((c: string | null): c is string => c !== null && c !== '');

    return {
      location,
      timeframe,
      characters
    };
  } catch (e) {
    console.error("Failed to extract scene metadata:", e);
    return previousMetadata || { location: null, timeframe: null, characters: [] };
  }
};

