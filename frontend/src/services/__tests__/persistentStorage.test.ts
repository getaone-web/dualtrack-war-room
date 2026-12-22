import { describe, expect, it } from 'vitest';
import { DEFAULT_GEMINI_MODEL, normalizeGeminiModel } from '../geminiService';
import { decodeConfigBundle, encodeConfigBundle } from '../persistentStorage';

describe('persistentStorage & geminiService', () => {
  it('encodes and decodes UTF-8 config transfer bundles cleanly', () => {
    const code = encodeConfigBundle({
      v: 1,
      gasUrl: 'https://script.google.com/macros/s/abc/exec',
      gasToken: 'dt-warroom-secret',
      workerUrl: 'https://stockpulse-proxy.example.workers.dev',
      geminiApiKey: 'AIzaTestKey123',
      geminiModel: 'gemini-3.5-flash-lite',
    });

    expect(code.startsWith('DTWR1:')).toBe(true);
    const decoded = decodeConfigBundle(code);
    expect(decoded.gasUrl).toBe('https://script.google.com/macros/s/abc/exec');
    expect(decoded.gasToken).toBe('dt-warroom-secret');
    expect(decoded.geminiModel).toBe('gemini-3.5-flash-lite');
  });

  it('migrates deprecated gemini-2.5-flash to gemini-helium while preserving valid selections', () => {
    expect(DEFAULT_GEMINI_MODEL).toBe('gemini-helium');
    expect(normalizeGeminiModel('')).toBe('gemini-helium');
    expect(normalizeGeminiModel('gemini-2.5-flash')).toBe('gemini-helium');
    expect(normalizeGeminiModel('models/gemini-2.5-flash')).toBe('gemini-helium');
    expect(normalizeGeminiModel('gemini-3.5-flash-lite')).toBe('gemini-3.5-flash-lite');
    expect(normalizeGeminiModel('models/gemini-4-neon')).toBe('gemini-4-neon');
  });
});
