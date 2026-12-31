'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const profile = require('../js/profile.js');

describe('profile helpers', () => {
  it('points at the public app API host', () => {
    assert.equal(profile.apiRoot(), 'https://api.tonportfolio.app');
  });

  it('accepts allowed avatar types and rejects others', () => {
    assert.equal(profile.avatarOk({ type: 'image/png', size: 12 }), '');
    assert.equal(profile.avatarOk({ type: 'image/svg+xml', size: 12 }), 'type');
    assert.equal(profile.avatarOk({ type: 'image/jpeg', size: profile.MAX_AVATAR_BYTES + 1 }), 'size');
  });
});
