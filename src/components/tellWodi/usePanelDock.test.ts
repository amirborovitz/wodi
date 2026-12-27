import { describe, expect, it } from 'vitest';
import type { ChatPanelGroup } from './chatQuestions';
import { weightBeforeOf } from './usePanelDock';

const weight = (title: string, kit?: string): ChatPanelGroup => ({
  title,
  control: kit === 'kettlebell' ? 'bells' : 'weight',
  ...(kit ? { kit } : {}),
  joiner: '→',
  prefix: '',
  fields: [{ slotId: title, field: 'weight', label: 'weight', unit: 'kg' }],
} as ChatPanelGroup);

const time: ChatPanelGroup = {
  title: 'Time', control: 'clock', joiner: ':', prefix: '',
  fields: [{ slotId: 'time', field: 'time', label: 'time', unit: '' }],
} as unknown as ChatPanelGroup;

// "What was your finish time? And the weights?" — one card, Gorillot 2026-12-26.
const card = [time, weight('Shoulder to Overhead', 'barbell'), weight('Power Clean', 'barbell'), weight('American Kettlebell Swing', 'kettlebell')];

describe('a weight starts on the one before it only on the same kit', () => {
  it('a barbell lift starts on the barbell lift before it', () => {
    expect(weightBeforeOf(card, 2)?.title).toBe('Shoulder to Overhead');
  });

  it('a kettlebell never starts on a barbell\'s weight', () => {
    expect(weightBeforeOf(card, 3)).toBeUndefined();
  });

  it('the first weight on the card has nothing before it', () => {
    expect(weightBeforeOf(card, 1)).toBeUndefined();
    expect(weightBeforeOf(card, 0)).toBeUndefined();
  });
});
