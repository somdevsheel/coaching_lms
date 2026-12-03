/// <reference types="jest" />
import { linkToRoute } from '../links';

describe('linkToRoute', () => {
  it('maps notification links to app screens', () => {
    expect(linkToRoute('/my/assignments')).toBe('/assignments');
    expect(linkToRoute('/my/fees')).toBe('/fees');
    expect(linkToRoute('/receipts/0b9d2f2e-6a4e-4d3c-9a57-0d8c8c1c2b11')).toBe('/fees');
    expect(linkToRoute('/live/0b9d2f2e-6a4e-4d3c-9a57-0d8c8c1c2b11')).toBe('/');
    expect(linkToRoute('/learn/lesson/0b9d2f2e-6a4e-4d3c-9a57-0d8c8c1c2b11')).toBe(
      '/lesson/0b9d2f2e-6a4e-4d3c-9a57-0d8c8c1c2b11',
    );
    expect(linkToRoute('/learn/0b9d2f2e-6a4e-4d3c-9a57-0d8c8c1c2b11')).toBe(
      '/course/0b9d2f2e-6a4e-4d3c-9a57-0d8c8c1c2b11',
    );
  });

  it('ignores links it has no screen for, including malformed ids', () => {
    expect(linkToRoute('/audit')).toBeNull();
    expect(linkToRoute('/learn/lesson/../../x')).toBeNull();
    expect(linkToRoute('https://evil.example/learn/x')).toBeNull();
  });
});
