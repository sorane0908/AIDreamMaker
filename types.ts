
import { Tab } from './constants';

export interface Character {
  id: string;
  name: string;
  gender: string;
  age: string;
  ability: string;
  personality: string;
  isOriginal: boolean;
  freeText: string;
}

export interface SceneMetadata {
  location: string | null;     // 場所
  timeframe: string | null;    // 時間帯
  characters: string[] | null; // その場にいるキャラクター
}

export interface GroundingSource {
  uri: string;
  title: string;
}

export interface ResearchResult {
  text: string;
  sources: GroundingSource[];
}

export type StoryLength = 'short' | 'normal' | 'long';
export type StoryModel = 'gemini-3.5-flash' | 'gemini-3.1-pro-preview' | 'gemini-3-flash-preview' | 'gemini-3-pro-preview' | 'gemini-2.5-flash' | 'gemini-2.5-pro';

export interface ExportedSettings {
  storyDirection: string;
  storyLength: StoryLength;
  characters: Character[];
  prologue: string;
  researchSourceResult: ResearchResult | null;
  researchCharacterResult1: ResearchResult | null;
  researchCharacterResult2: ResearchResult | null;
  selectedModel?: StoryModel;
  historyLookbackCount?: number;
  thinkingBudget?: number;
  storyHistory?: string[];
  latestMetadata?: SceneMetadata | null;
  metadataHistory?: (SceneMetadata | null)[];
  useMetadata?: boolean;
  directivesHistory?: string[];
  latestBlockDirective?: string;
}

export interface StoryGenerationResult {
  story: string;
  suggestions: string[];
}

export interface AppState {
  storyDirection: string;
  storyLength: StoryLength;
  characters: Character[];
  prologue: string;
  researchSourceResult: ResearchResult | null;
  researchCharacterResult1: ResearchResult | null;
  researchCharacterResult2: ResearchResult | null;
  selectedModel: StoryModel;
  storyHistory: string[];
  researchSourceTopic: string;
  researchCharacterTopic1: string;
  researchCharacterTopic2: string;
  activeTab: Tab;
  historyLookbackCount: number;
  thinkingBudget: number;
  latestMetadata?: SceneMetadata | null;
  metadataHistory?: (SceneMetadata | null)[];
  useMetadata?: boolean;
  directivesHistory?: string[];
  latestBlockDirective?: string;
}
