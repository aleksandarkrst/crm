// Unit tests of the side a ⋯ menu opens on (settings/parts.tsx FloatMenu): `npm test` in frontend.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { menuSide } from '../src/screens/settings/menuPlace.ts';

const view = 900;
/** A 32 px button whose top is at `top`. */
const at = (top: number) => ({ top, bottom: top + 32 });

describe('menuSide, default placement (settings tables)', () => {
  it('opens under the button when there is room under it', () => {
    assert.equal(menuSide(at(300), view), 'below');
  });

  it('opens above near the bottom of the window', () => {
    assert.equal(menuSide(at(700), view), 'above');
  });

  it('stays under the button near the top even when the room under it is short', () => {
    assert.equal(menuSide(at(200), 400), 'below');
  });

  // CD-587: My time off's row ⋯ (Details, Withdraw: about 72 px) opened above with 226 px free under it.
  const twoItems = 72;

  it('opens a short measured menu under its button lower in the window, where the max height would not fit', () => {
    // 1280 × 720, the second row: 226 px under the button.
    assert.equal(menuSide({ top: 464, bottom: 494 }, 720, 'below', twoItems), 'below');
    // 375 × 812, a phone row: 267 px under the button.
    assert.equal(menuSide({ top: 515, bottom: 545 }, 812, 'below', twoItems), 'below');
  });

  it('flips a measured menu above only when it does not fit under the button', () => {
    // 85 px under the button: 72 + the 6 px gap + the 8 px margin don't fit.
    assert.equal(menuSide(at(783), view, 'below', twoItems), 'above');
    assert.equal(menuSide(at(782), view, 'below', twoItems), 'below');
  });

  it('stays under the button when the measured menu fits on neither side', () => {
    assert.equal(menuSide(at(60), 150, 'below', twoItems), 'below');
  });
});

describe("menuSide, placement 'above' (company page contact rows, CD-534 staging QA case 12)", () => {
  // Two items, as on a contact row: Edit contact, Remove from <company>.
  const twoItems = 80;

  it('opens above the button, as on board C-Company, even with plenty of room under it', () => {
    assert.equal(menuSide(at(300), view, 'above', twoItems), 'above');
  });

  it('opens above as soon as the measured menu fits there', () => {
    assert.equal(menuSide(at(94), view, 'above', twoItems), 'above');
  });

  it('flips under the button when the menu would run past the top of the window (a top row scrolled up)', () => {
    assert.equal(menuSide(at(60), view, 'above', twoItems), 'below');
  });

  it('assumes the max height before the menu is measured', () => {
    assert.equal(menuSide(at(200), view, 'above'), 'below');
    assert.equal(menuSide(at(300), view, 'above'), 'above');
  });

  it('takes the side with more room when it fits on neither', () => {
    assert.equal(menuSide(at(200), 400, 'above', 300), 'above');
    assert.equal(menuSide(at(100), 400, 'above', 300), 'below');
  });
});
