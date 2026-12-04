import type { FeatureManifest } from './shared/lib/manifest.ts';

import { manifest as auth } from './features/auth/manifest.ts';
import { manifest as walletCore } from './features/wallet-core/manifest.ts';
import { manifest as storage } from './features/storage/manifest.ts';
import { manifest as settings } from './features/settings/manifest.ts';
import { manifest as journal } from './features/journal/manifest.ts';
import { manifest as anchoring } from './features/anchoring/manifest.ts';
import { manifest as cosigning } from './features/cosigning/manifest.ts';
import { manifest as signRequest } from './features/sign-request/manifest.ts';
import { manifest as disclosure } from './features/disclosure/manifest.ts';
import { manifest as proofCollection } from './features/proof-collection/manifest.ts';
import { manifest as qr } from './features/qr/manifest.ts';
import { manifest as camera } from './features/camera/manifest.ts';
import { manifest as capture } from './features/capture/manifest.ts';
import { manifest as connections } from './features/connections/manifest.ts';
import { manifest as governance } from './features/governance/manifest.ts';
import { manifest as transport } from './features/transport/manifest.ts';
import { manifest as presence } from './features/presence/manifest.ts';
import { manifest as recovery } from './features/recovery/manifest.ts';
import { manifest as theme } from './features/theme/manifest.ts';
import { manifest as onboarding } from './features/onboarding/manifest.ts';
import { manifest as messaging } from './features/messaging/manifest.ts';
import { manifest as identityGate } from './features/identity-gate/manifest.ts';
import { manifest as familyTree } from './features/family-tree/manifest.ts';
import { manifest as friendsTrees } from './features/friends-trees/manifest.ts';
import { manifest as education } from './features/education/manifest.ts';
import { manifest as liveness } from './features/liveness/manifest.ts';
import { manifest as moveChain } from './features/move-chain/manifest.ts';
import { manifest as arena } from './features/arena/manifest.ts';
import { manifest as circlePhrase } from './features/circle-phrase/manifest.ts';
import { manifest as inbox } from './features/inbox/manifest.ts';
import { manifest as faceUnlock } from './features/face-unlock/manifest.ts';
import { manifest as moneyKey } from './features/money-key/manifest.ts';

// Dormant scaffolding — paused until the Phase 7+ wallet-bot launch
// session brings the bot online. Trimmed 2026-09-03 (wallet-wide gut
// check): snapshot-builder, suggested-questions, temporal, and sign-in
// were removed as inert bot scaffolding with zero importers. persona
// stays because its types.ts is the frontend half of the PFOR-027
// cross-repo parity contract with supabase/functions/_shared/persona.ts.
import { manifest as persona } from './features/persona/manifest.ts';

export const features: readonly FeatureManifest[] = [
  auth,
  walletCore,
  storage,
  settings,
  journal,
  anchoring,
  cosigning,
  signRequest,
  disclosure,
  proofCollection,
  qr,
  camera,
  capture,
  connections,
  governance,
  transport,
  presence,
  recovery,
  theme,
  onboarding,
  messaging,
  identityGate,
  familyTree,
  friendsTrees,
  education,
  liveness,
  moveChain,
  arena,
  circlePhrase,
  inbox,
  faceUnlock,
  moneyKey,
  persona,
];
