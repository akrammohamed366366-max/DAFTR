import { readFileSync } from 'node:fs';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

const PROJECT_ID = 'daftr-123-rules-test';
const OWNER_UID = 'owner_uid_1';
const STAFF_UID = 'staff_uid_1';
const ATTACKER_UID = 'attacker_uid_2';
const UNVERIFIED_UID = 'unverified_uid_3';
const INVITED_UID = 'invited_uid_4';
const ADMIN_UID = 'admin_uid_5';

const SHOP_ID = OWNER_UID;
const OTHER_SHOP_ID = ATTACKER_UID;

let testEnv: RulesTestEnvironment;

function verifiedCtx(uid: string, email: string, extraClaims: Record<string, unknown> = {}) {
  return testEnv.authenticatedContext(uid, {
    email,
    email_verified: true,
    ...extraClaims,
  });
}

function unverifiedCtx(uid: string, email: string) {
  return testEnv.authenticatedContext(uid, {
    email,
    email_verified: false,
  });
}

async function seedBaselineData() {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const now = Timestamp.now();

    await setDoc(doc(db, 'admins', ADMIN_UID), { email: 'admin@example.com' });

    await setDoc(doc(db, 'config', 'app'), { secretFlag: true });
    await setDoc(doc(db, 'emailCodes', OWNER_UID), {
      codeHash: 'a'.repeat(64),
      salt: 'b'.repeat(32),
      expiresAt: now,
      attempts: 0,
      lastSentAt: now,
    });
    await setDoc(doc(db, 'users', UNVERIFIED_UID), {
      emailVerifiedByCode: true,
    });

    await setDoc(doc(db, 'shops', SHOP_ID), {
      name: 'Cairo Mart',
      city: 'Cairo',
      currency: 'EGP',
      ownerId: OWNER_UID,
      members: {
        [OWNER_UID]: 'owner',
        [STAFF_UID]: 'staff',
      },
      memberEmails: {
        [OWNER_UID]: 'owner@example.com',
        [STAFF_UID]: 'staff@example.com',
      },
      invitedEmails: ['invited@example.com'],
      plan: 'free',
      createdAt: now,
    });

    await setDoc(doc(db, 'shops', SHOP_ID, 'counters', 'stats'), {
      productCount: 1,
      updatedAt: now,
    });

    await setDoc(doc(db, 'shops', SHOP_ID, 'products', 'prod_1'), {
      name: 'Sugar 1kg',
      price: 40,
      cost: 32,
      quantity: 10,
      lowStockThreshold: 5,
      createdAt: now,
    });

    await setDoc(doc(db, 'shops', SHOP_ID, 'customers', 'cust_1'), {
      name: 'Mahmoud',
      phone: '01012345678',
      balance: 100,
    });

    await setDoc(doc(db, 'shops', SHOP_ID, 'transactions', 'tx_1'), {
      type: 'sale',
      items: [{ productId: 'prod_1', name: 'Sugar 1kg', qty: 1, price: 40, cost: 32 }],
      total: 40,
      paymentMethod: 'cash',
      cancelled: false,
      createdAt: now,
    });

    await setDoc(doc(db, 'shops', OTHER_SHOP_ID), {
      name: 'Other Shop',
      city: 'Alex',
      currency: 'EGP',
      ownerId: ATTACKER_UID,
      members: { [ATTACKER_UID]: 'owner' },
      invitedEmails: [],
      plan: 'free',
      createdAt: now,
    });
  });
}

describe('Firestore security rules', () => {
  beforeAll(async () => {
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules: readFileSync('firestore.rules', 'utf8'),
      },
    });
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await seedBaselineData();
  });

  afterAll(async () => {
    await testEnv.cleanup();
  });

  // 1. Unauthenticated access
  it('blocks unauthenticated reads and writes everywhere', async () => {
    const db = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(db, 'shops', SHOP_ID)));
    await assertFails(getDoc(doc(db, 'shops', SHOP_ID, 'products', 'prod_1')));
    await assertFails(getDoc(doc(db, 'config', 'app')));
    await assertFails(getDoc(doc(db, 'emailCodes', OWNER_UID)));
    await assertFails(
      setDoc(doc(db, 'shops', 'unauth_shop'), {
        name: 'Bad',
        city: '',
        currency: 'EGP',
        ownerId: 'x',
        members: { x: 'owner' },
        plan: 'free',
        createdAt: serverTimestamp(),
      })
    );
  });

  // 2. Unverified email access (even if a legacy users/{uid}.emailVerifiedByCode flag exists)
  it('blocks unverified email users from reading or writing shops and invites even with legacy flag', async () => {
    const db = unverifiedCtx(UNVERIFIED_UID, 'invited@example.com').firestore();
    await assertFails(getDoc(doc(db, 'shops', SHOP_ID)));
    await assertFails(getDoc(doc(db, 'shops', SHOP_ID, 'products', 'prod_1')));
    await assertFails(getDoc(doc(db, 'users', UNVERIFIED_UID)));
    await assertFails(
      setDoc(doc(db, 'shops', UNVERIFIED_UID), {
        name: 'Unverified Shop',
        city: '',
        currency: 'EGP',
        ownerId: UNVERIFIED_UID,
        members: { [UNVERIFIED_UID]: 'owner' },
        plan: 'free',
        createdAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(db, 'shops', SHOP_ID), {
        members: { [OWNER_UID]: 'owner', [STAFF_UID]: 'staff', [UNVERIFIED_UID]: 'staff' },
      })
    );
  });

  // 3. Cross-tenant isolation (read & write another shop)
  it('prevents reading or writing another shop and its subcollections', async () => {
    const db = verifiedCtx(ATTACKER_UID, 'attacker@example.com').firestore();
    await assertFails(getDoc(doc(db, 'shops', SHOP_ID)));
    await assertFails(getDoc(doc(db, 'shops', SHOP_ID, 'products', 'prod_1')));
    await assertFails(getDoc(doc(db, 'shops', SHOP_ID, 'customers', 'cust_1')));
    await assertFails(getDoc(doc(db, 'shops', SHOP_ID, 'transactions', 'tx_1')));
    await assertFails(updateDoc(doc(db, 'shops', SHOP_ID), { name: 'Hacked' }));
    await assertFails(
      updateDoc(doc(db, 'shops', SHOP_ID, 'products', 'prod_1'), { price: 0 })
    );
  });

  // 4. Privilege escalation
  it('blocks self-promotion to owner, self-adding to another shop, changing ownerId, and setting plan to business', async () => {
    const staffDb = verifiedCtx(STAFF_UID, 'staff@example.com').firestore();
    await assertFails(
      updateDoc(doc(staffDb, 'shops', SHOP_ID), {
        members: { [OWNER_UID]: 'owner', [STAFF_UID]: 'owner' },
      })
    );
    await assertFails(
      updateDoc(doc(staffDb, 'shops', SHOP_ID), { ownerId: STAFF_UID })
    );

    const attackerDb = verifiedCtx(ATTACKER_UID, 'attacker@example.com').firestore();
    await assertFails(
      updateDoc(doc(attackerDb, 'shops', SHOP_ID), {
        members: { [OWNER_UID]: 'owner', [STAFF_UID]: 'staff', [ATTACKER_UID]: 'staff' },
      })
    );

    const ownerDb = verifiedCtx(OWNER_UID, 'owner@example.com').firestore();
    await assertFails(updateDoc(doc(ownerDb, 'shops', SHOP_ID), { plan: 'business' }));
    await assertFails(updateDoc(doc(ownerDb, 'shops', SHOP_ID), { plan: 'pro' }));
    await assertFails(updateDoc(doc(ownerDb, 'shops', SHOP_ID), { ownerId: STAFF_UID }));

    // Cannot create a shop on paid plan
    const newOwnerDb = verifiedCtx('new_owner_99', 'new@example.com').firestore();
    await assertFails(
      setDoc(doc(newOwnerDb, 'shops', 'new_owner_99'), {
        name: 'Paid Cheat',
        city: '',
        currency: 'EGP',
        ownerId: 'new_owner_99',
        members: { new_owner_99: 'owner' },
        plan: 'business',
        createdAt: serverTimestamp(),
      })
    );
  });

  // 5. Validation: negative quantity, huge strings, bad transaction items, fake createdAt
  it('rejects negative quantities, huge strings, malformed items, and forged createdAt', async () => {
    const ownerDb = verifiedCtx(OWNER_UID, 'owner@example.com').firestore();

    // Negative quantity
    const negBatch = writeBatch(ownerDb);
    negBatch.set(doc(ownerDb, 'shops', SHOP_ID, 'products', 'prod_neg'), {
      name: 'Negative Item',
      price: 10,
      cost: 5,
      quantity: -5,
      lowStockThreshold: 2,
      createdAt: serverTimestamp(),
    });
    negBatch.update(doc(ownerDb, 'shops', SHOP_ID, 'counters', 'stats'), {
      productCount: 2,
      updatedAt: serverTimestamp(),
    });
    await assertFails(negBatch.commit());

    // Huge string name (>120 chars)
    const hugeBatch = writeBatch(ownerDb);
    hugeBatch.set(doc(ownerDb, 'shops', SHOP_ID, 'products', 'prod_huge'), {
      name: 'X'.repeat(500),
      price: 10,
      cost: 5,
      quantity: 1,
      lowStockThreshold: 2,
      createdAt: serverTimestamp(),
    });
    hugeBatch.update(doc(ownerDb, 'shops', SHOP_ID, 'counters', 'stats'), {
      productCount: 2,
      updatedAt: serverTimestamp(),
    });
    await assertFails(hugeBatch.commit());

    // Transaction with negative item qty and forged timestamp
    await assertFails(
      setDoc(doc(ownerDb, 'shops', SHOP_ID, 'transactions', 'tx_bad_qty'), {
        type: 'sale',
        items: [{ productId: 'prod_1', name: 'Sugar', qty: -2, price: 40, cost: 32 }],
        total: 40,
        paymentMethod: 'cash',
        createdAt: serverTimestamp(),
      })
    );

    await assertFails(
      setDoc(doc(ownerDb, 'shops', SHOP_ID, 'transactions', 'tx_bad_ts'), {
        type: 'sale',
        items: [{ productId: 'prod_1', name: 'Sugar', qty: 1, price: 40, cost: 32 }],
        total: 40,
        paymentMethod: 'cash',
        createdAt: Timestamp.fromMillis(1000),
      })
    );
  });

  // 6. Staff restrictions
  it('prevents staff from deleting records, changing product cost/price, or changing shop plan', async () => {
    const staffDb = verifiedCtx(STAFF_UID, 'staff@example.com').firestore();
    await assertFails(deleteDoc(doc(staffDb, 'shops', SHOP_ID, 'products', 'prod_1')));
    await assertFails(deleteDoc(doc(staffDb, 'shops', SHOP_ID, 'customers', 'cust_1')));
    await assertFails(
      updateDoc(doc(staffDb, 'shops', SHOP_ID, 'products', 'prod_1'), { cost: 1 })
    );
    await assertFails(
      updateDoc(doc(staffDb, 'shops', SHOP_ID, 'products', 'prod_1'), { price: 1 })
    );
    await assertFails(updateDoc(doc(staffDb, 'shops', SHOP_ID), { plan: 'pro' }));
    // Staff CAN decrement quantity during a sale
    await assertSucceeds(
      updateDoc(doc(staffDb, 'shops', SHOP_ID, 'products', 'prod_1'), { quantity: 8 })
    );
  });

  // 7. Server-only and legacy collections deny-all
  it('denies client reads/writes to /config, /users, and legacy /emailCodes even for admins', async () => {
    const adminDb = verifiedCtx(ADMIN_UID, 'admin@example.com', { admin: true }).firestore();
    await assertFails(getDoc(doc(adminDb, 'config', 'app')));
    await assertFails(setDoc(doc(adminDb, 'config', 'app'), { hacked: true }));
    await assertFails(getDoc(doc(adminDb, 'emailCodes', OWNER_UID)));
    await assertFails(deleteDoc(doc(adminDb, 'emailCodes', OWNER_UID)));
    await assertFails(getDoc(doc(adminDb, 'users', UNVERIFIED_UID)));
  });

  // 8. Free-plan product limit enforced via counters/stats
  it('enforces the free-plan 50-product limit atomically using counters/stats', async () => {
    const ownerDb = verifiedCtx(OWNER_UID, 'owner@example.com').firestore();

    // Legitimate product #2 with counter increment passes
    const okBatch = writeBatch(ownerDb);
    okBatch.set(doc(ownerDb, 'shops', SHOP_ID, 'products', 'prod_2'), {
      name: 'Rice 1kg',
      price: 35,
      cost: 28,
      quantity: 5,
      lowStockThreshold: 2,
      createdAt: serverTimestamp(),
    });
    okBatch.update(doc(ownerDb, 'shops', SHOP_ID, 'counters', 'stats'), {
      productCount: 2,
      updatedAt: serverTimestamp(),
    });
    await assertSucceeds(okBatch.commit());

    // Bypassing counter update fails
    await assertFails(
      setDoc(doc(ownerDb, 'shops', SHOP_ID, 'products', 'prod_no_counter'), {
        name: 'Sneaky Item',
        price: 10,
        cost: 5,
        quantity: 1,
        lowStockThreshold: 1,
        createdAt: serverTimestamp(),
      })
    );

    // At 50 products, creating #51 fails
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'shops', SHOP_ID, 'counters', 'stats'), {
        productCount: 50,
        updatedAt: Timestamp.now(),
      });
    });

    const overBatch = writeBatch(ownerDb);
    overBatch.set(doc(ownerDb, 'shops', SHOP_ID, 'products', 'prod_51'), {
      name: 'Over Limit',
      price: 10,
      cost: 5,
      quantity: 1,
      lowStockThreshold: 1,
      createdAt: serverTimestamp(),
    });
    overBatch.update(doc(ownerDb, 'shops', SHOP_ID, 'counters', 'stats'), {
      productCount: 51,
      updatedAt: serverTimestamp(),
    });
    await assertFails(overBatch.commit());
  });

  // 9. Upgrade request spam protection (deterministic ID = shopId)
  it('enforces one pending upgradeRequest per shop via deterministic doc ID', async () => {
    const ownerDb = verifiedCtx(OWNER_UID, 'owner@example.com').firestore();
    const adminDb = verifiedCtx(ADMIN_UID, 'admin@example.com', { admin: true }).firestore();

    // Arbitrary random doc ID rejected
    await assertFails(
      setDoc(doc(ownerDb, 'upgradeRequests', 'random_spam_id'), {
        shopId: SHOP_ID,
        shopName: 'Cairo Mart',
        currentPlan: 'free',
        requestedPlan: 'pro',
        name: 'Owner',
        phone: '01012345678',
        requestedByUid: OWNER_UID,
        status: 'pending',
        createdAt: serverTimestamp(),
      })
    );

    // First deterministic request succeeds
    await assertSucceeds(
      setDoc(doc(ownerDb, 'upgradeRequests', SHOP_ID), {
        shopId: SHOP_ID,
        shopName: 'Cairo Mart',
        currentPlan: 'free',
        requestedPlan: 'pro',
        name: 'Owner',
        phone: '01012345678',
        requestedByUid: OWNER_UID,
        status: 'pending',
        createdAt: serverTimestamp(),
      })
    );

    // Cannot overwrite while pending
    await assertFails(
      updateDoc(doc(ownerDb, 'upgradeRequests', SHOP_ID), {
        requestedPlan: 'business',
        status: 'pending',
        createdAt: serverTimestamp(),
      })
    );

    // Admin rejects, owner can then re-submit
    await assertSucceeds(
      updateDoc(doc(adminDb, 'upgradeRequests', SHOP_ID), {
        status: 'rejected',
        reviewedAt: serverTimestamp(),
      })
    );

    await assertSucceeds(
      updateDoc(doc(ownerDb, 'upgradeRequests', SHOP_ID), {
        requestedPlan: 'business',
        status: 'pending',
        createdAt: serverTimestamp(),
      })
    );
  });

  // 10. Legitimate admin plan update & invited verified user join
  it('allows verified admin to update plan and verified invited user to join as staff', async () => {
    const adminDb = verifiedCtx(ADMIN_UID, 'admin@example.com', { admin: true }).firestore();
    await assertSucceeds(
      updateDoc(doc(adminDb, 'shops', SHOP_ID), {
        plan: 'pro',
        planExpiresAt: Timestamp.fromMillis(Date.now() + 30 * 24 * 60 * 60 * 1000),
      })
    );

    const invitedDb = verifiedCtx(INVITED_UID, 'invited@example.com').firestore();
    await assertSucceeds(
      updateDoc(doc(invitedDb, 'shops', SHOP_ID), {
        members: { [OWNER_UID]: 'owner', [STAFF_UID]: 'staff', [INVITED_UID]: 'staff' },
        memberEmails: {
          [OWNER_UID]: 'owner@example.com',
          [STAFF_UID]: 'staff@example.com',
          [INVITED_UID]: 'invited@example.com',
        },
        invitedEmails: [],
      })
    );
  });
});
