import type { StoryModel } from './types';

export enum Tab {
  Settings = '設定',
  Story = '物語を紡ぐ',
}

export interface StoryModelOption {
  id: StoryModel;
  label: string;
  description: string;
}

export const STORY_MODELS: StoryModelOption[] = [
  {
    id: 'gemini-4-hydrogen',
    label: 'gemini-4-hydrogen (推奨・高速)',
    description: '速度と品質のバランスに優れた最新の標準モデル（Gemini 4 Flash相当）',
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'gemini-3.5-flash-lite (最速・軽量)',
    description: '応答速度とコスト効率を重視した軽量モデル',
  },
  {
    id: 'gemini-4-neon',
    label: 'gemini-4-neon (高品質・有料APIキー向け)',
    description: '高度な表現力と構成力を備えた上位モデル（Gemini 4 Pro相当）',
  },
  {
    id: 'gemini-4-argon',
    label: 'gemini-4-argon (高精度・有料APIキー向け)',
    description: '深い思考と応答速度のバランスが取れた上位モデル',
  },
  {
    id: 'gemini-4-carbon',
    label: 'gemini-4-carbon (熟考・最高品質・有料APIキー向け)',
    description: '最も深い推論と緻密な描写を行う最上位モデル',
  },
];

