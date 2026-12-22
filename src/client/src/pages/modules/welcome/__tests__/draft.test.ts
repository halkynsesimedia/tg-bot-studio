import { expect, test } from 'bun:test';
import { greetingDraft, saveGreetings, visibleGreeting } from '../draft';

test('editing one legacy greeting preserves the other message and shared keyboard', () => {
  const previous = {
    template: 'Welcome!',
    goodbyeText: 'Bye',
    goodbyeMediaUrl: 'upload:legacy',
    buttonsJson: JSON.stringify([{ text: 'Info', url: 'https://example.org' }]),
  };
  const v = greetingDraft(previous, 'welcome');
  v.buttons = '';
  const { payload } = saveGreetings({ ...previous, _welcomeDraft: v });
  expect(payload).not.toHaveProperty('_welcomeDraft');
  expect(payload?.goodbyeMediaUrl).toBe(previous.goodbyeMediaUrl);
  expect(greetingDraft(payload!, 'goodbye').buttons).toBe(previous.buttonsJson);
  expect(greetingDraft(payload!, 'welcome').buttons).toBe('');
});
test('a topic album and multi-answer quiz survive a round trip', () => {
  const welcome = greetingDraft({ template: 'Hi {first_name}' }, 'welcome');
  welcome.thread = '42';
  welcome.files = [
    {
      kind: 'photo',
      id: 'photo',
      library: true,
      name: 'cover.webp',
      mime: 'image/webp',
      size: 128,
      saved: true,
    },
    {
      kind: 'video',
      id: 'ed24e324-0302-4e74-bfdc-8db641278805',
      library: false,
      name: 'video.mp4',
      mime: 'video/mp4',
      size: 512,
      saved: true,
    },
  ];
  const goodbye = greetingDraft({ goodbyeText: 'Bye' }, 'goodbye');
  goodbye.mode = 'quiz';
  goodbye.fields = {
    question: 'Choose',
    options: 'One\nTwo\nThree',
    correct: '1, 3',
    explanation: 'Odd',
  };
  goodbye.multiple = true;
  goodbye.anonymous = false;
  goodbye.duration = '60';
  expect(visibleGreeting(goodbye).messageText).toBe('');
  expect(goodbye.messageText).toBe('Bye');
  const { payload } = saveGreetings({ _welcomeDraft: welcome, _goodbyeDraft: goodbye });
  expect(payload?.goodbyeText).toBe('');
  const loaded = JSON.parse(JSON.stringify(payload));
  expect(greetingDraft(loaded, 'welcome')).toEqual(welcome);
  expect(greetingDraft(loaded, 'goodbye')).toEqual({ ...goodbye, messageText: '' });
});
test('zero coordinates and a live duration are restored and validated', () => {
  const v = greetingDraft({}, 'welcome');
  v.mode = 'location';
  v.fields = { latitude: '0', longitude: '0' };
  v.live = '59';
  expect(saveGreetings({ _welcomeDraft: v }).error).toBe('invalid');
  v.live = '60';
  const { payload } = saveGreetings({ _welcomeDraft: v });
  expect(greetingDraft(payload!, 'welcome')).toEqual(v);
});
