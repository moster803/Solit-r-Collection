/**
 * "Über & Lizenzen": app name, version, privacy statement, font licenses (full OFL text
 * on request). Loaded lazily (dynamic import), so the license texts are not part of the
 * start-up bundle; the chunk is precached like every other asset.
 */

import barlowLicense from '../../assets/fonts/OFL-BarlowSemiCondensed.txt?raw';
import frauncesLicense from '../../assets/fonts/OFL-Fraunces.txt?raw';
import atkinsonLicense from '../../assets/fonts/OFL-AtkinsonHyperlegibleNext.txt?raw';
import { h } from '../dom';
import { t } from '../i18n';
import { APP_VERSION, BUILD_ID, IS_BETA } from '../context';

export interface FontCredit {
  name: string;
  version: string;
  use: keyof typeof t.about.fontUse;
  copyright: string;
  source: string;
  licenseText: string;
}

/** Keep in sync with src/assets/fonts/README.md. */
export const FONT_CREDITS: readonly FontCredit[] = [
  {
    name: 'Barlow Semi Condensed',
    version: '1.408',
    use: 'ranks',
    copyright: 'Copyright 2017 The Barlow Project Authors (https://github.com/jpt/barlow)',
    source: 'github.com/jpt/barlow',
    licenseText: barlowLicense,
  },
  {
    name: 'Fraunces',
    version: '1.000',
    use: 'headings',
    copyright: 'Copyright 2020 The Fraunces Project Authors (github.com/undercasetype/Fraunces)',
    source: 'github.com/undercasetype/Fraunces',
    licenseText: frauncesLicense,
  },
  {
    name: 'Atkinson Hyperlegible Next',
    version: '2.001',
    use: 'large',
    copyright: 'Copyright 2020-2024 The Atkinson Hyperlegible Next Project Authors (https://github.com/googlefonts/atkinson-hyperlegible-next)',
    source: 'github.com/googlefonts/atkinson-hyperlegible-next',
    licenseText: atkinsonLicense,
  },
];

export function buildAboutBody(): HTMLElement[] {
  const A = t.about;
  const head = h(
    'div',
    { class: 'about-head' },
    h('div', { class: 'about-name' }, t.launcher.title, IS_BETA ? h('span', { class: 'badge' }, t.launcher.testBadge) : null),
    h('div', { class: 'note', 'data-about': 'version' }, A.version(`${APP_VERSION} (${BUILD_ID})`)),
  );
  const fonts = FONT_CREDITS.map((fc) =>
    h(
      'section',
      { class: 'credit', 'data-font': fc.name },
      h('h4', {}, fc.name),
      h('p', { class: 'note' }, `${A.fontUse[fc.use]} · ${A.version(fc.version)} · ${fc.source}`),
      h('p', { class: 'note' }, fc.copyright),
      h('p', { class: 'note' }, A.license),
      h('details', {}, h('summary', {}, A.showLicense), h('pre', { class: 'license', tabindex: '0' }, fc.licenseText)),
    ),
  );
  return [
    head,
    h('h3', {}, A.privacyTitle),
    h('ul', { class: 'about-list' }, ...A.privacy.map((p) => h('li', {}, p))),
    h('h3', {}, A.artTitle),
    h('p', { class: 'note' }, A.art),
    h('h3', {}, A.fontsTitle),
    h('p', { class: 'note' }, A.fontsIntro),
    ...fonts,
  ];
}
