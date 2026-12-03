import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWhatsAppShareUrl,
  estimateSpeechSeconds,
  formatAudioDuration,
  selectPreferredVoice,
} from './speechVoice';

test('selectPreferredVoice prioritizes ur-PK -> hi-IN -> en-GB fallback', () => {
  const withUrdu = [
    { lang: 'en-US', name: 'US' },
    { lang: 'en-GB', name: 'UK' },
    { lang: 'hi-IN', name: 'Hindi' },
    { lang: 'ur-PK', name: 'Urdu PK' },
  ];
  assert.equal(selectPreferredVoice(withUrdu)?.lang, 'ur-PK');

  const withHindi = [
    { lang: 'en-US', name: 'US' },
    { lang: 'en-GB', name: 'UK' },
    { lang: 'hi-IN', name: 'Hindi' },
  ];
  assert.equal(selectPreferredVoice(withHindi)?.lang, 'hi-IN');

  const withUk = [
    { lang: 'fr-FR', name: 'French' },
    { lang: 'en-GB', name: 'UK' },
  ];
  assert.equal(selectPreferredVoice(withUk)?.lang, 'en-GB');

  assert.equal(selectPreferredVoice([]), null);
});

test('estimateSpeechSeconds and formatAudioDuration compute readable bounds', () => {
  assert.equal(estimateSpeechSeconds('Salam'), 4);
  assert.equal(formatAudioDuration(estimateSpeechSeconds('Salam')), '0:04');
  assert.equal(formatAudioDuration(14), '0:14');
});

test('buildWhatsAppShareUrl produces URL-encoded wa.me dispatch link', () => {
  const url = buildWhatsAppShareUrl('Salam Bilal! 27.2t pickup +PKR 0');
  assert.equal(url, 'https://wa.me/?text=Salam%20Bilal!%2027.2t%20pickup%20%2BPKR%200');
});
