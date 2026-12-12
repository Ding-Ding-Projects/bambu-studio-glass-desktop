// What a feature's state means on this website. Shared by the build and site/feature-docs.mjs.
export const STATES = {
  here: { label: 'Works here', icon: 'okcircle', chip: 'ok', long: 'It works on this website.' },
  part: { label: 'Partly here', icon: 'pending', chip: 'acc', long: 'Part of it works on this website.' },
  article: { label: 'Article only', icon: 'article', chip: 'mute', long: 'This website describes it and builds nothing for it.' },
  todo: { label: 'Not built yet', icon: 'construction', chip: 'warn', long: 'It is meant to work on this website and is not built here yet.' },
};
