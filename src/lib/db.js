import { neon } from '@neondatabase/serverless';
import { DATABASE_URL } from '$env/static/private';
import { STICKER_SETS } from './data.js';

function sql() {
  return neon(DATABASE_URL);
}

export async function ensureSchema() {
  const db = sql();
  await db`
    CREATE TABLE IF NOT EXISTS orders (
      id               SERIAL PRIMARY KEY,
      customer_name    TEXT NOT NULL,
      customer_email   TEXT DEFAULT '',
      customer_address TEXT NOT NULL,
      customer_notes   TEXT DEFAULT '',
      items            JSONB NOT NULL,
      subtotal         NUMERIC(10,2),
      shipping         NUMERIC(10,2),
      total            NUMERIC(10,2) NOT NULL,
      status           TEXT DEFAULT 'new',
      notes            TEXT DEFAULT '',
      created_at       TIMESTAMPTZ DEFAULT NOW()
    )
  `;
  await db`
    CREATE TABLE IF NOT EXISTS settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `;
  await db`
    CREATE TABLE IF NOT EXISTS sticker_sets (
      id            TEXT PRIMARY KEY,
      name          TEXT NOT NULL,
      tagline       TEXT    DEFAULT '',
      color         TEXT    DEFAULT '#6ddc8a',
      image         TEXT    DEFAULT '',
      sheet_a_id    TEXT    DEFAULT '',
      sheet_a_name  TEXT    DEFAULT '',
      sheet_a_blurb TEXT    DEFAULT '',
      sheet_b_id    TEXT    DEFAULT '',
      sheet_b_name  TEXT    DEFAULT '',
      sheet_b_blurb TEXT    DEFAULT '',
      sort_order    INTEGER DEFAULT 0,
      active        BOOLEAN DEFAULT true,
      created_at    TIMESTAMPTZ DEFAULT NOW()
    )
  `;
  // Add per-sheet image columns if they don't exist yet (migration)
  await db`ALTER TABLE sticker_sets ADD COLUMN IF NOT EXISTS sheet_a_image TEXT DEFAULT ''`;
  await db`ALTER TABLE sticker_sets ADD COLUMN IF NOT EXISTS sheet_b_image TEXT DEFAULT ''`;
  // Add delivery method column if it doesn't exist yet (migration)
  await db`ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_method TEXT DEFAULT 'mail'`;
  // Add flexible sheets + per-set pricing columns (migration)
  await db`ALTER TABLE sticker_sets ADD COLUMN IF NOT EXISTS sheets JSONB DEFAULT '[]'`;
  await db`ALTER TABLE sticker_sets ADD COLUMN IF NOT EXISTS price_sheet NUMERIC(10,2) DEFAULT 2.00`;
  await db`ALTER TABLE sticker_sets ADD COLUMN IF NOT EXISTS price_set   NUMERIC(10,2) DEFAULT 3.00`;
  // Add paid column (migration)
  await db`ALTER TABLE orders ADD COLUMN IF NOT EXISTS paid BOOLEAN DEFAULT false`;
  // Add sticker set status column (migration) — new | active | coming_soon | retiring_soon | inactive
  await db`ALTER TABLE sticker_sets ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'active'`;
  await db`UPDATE sticker_sets SET status = 'inactive' WHERE active = false AND status = 'active'`;
  // Add apple_pay column (migration)
  await db`ALTER TABLE orders ADD COLUMN IF NOT EXISTS apple_pay BOOLEAN DEFAULT false`;
  // Add pick-your-own columns (migration)
  await db`ALTER TABLE sticker_sets ADD COLUMN IF NOT EXISTS set_type TEXT DEFAULT 'standard'`;
  await db`ALTER TABLE sticker_sets ADD COLUMN IF NOT EXISTS pyo_pick_count INTEGER DEFAULT 2`;
  await db`ALTER TABLE sticker_sets ADD COLUMN IF NOT EXISTS pyo_free_count INTEGER DEFAULT 1`;
  await db`ALTER TABLE sticker_sets ADD COLUMN IF NOT EXISTS pyo_price NUMERIC(10,2) DEFAULT 4.00`;
  // Sale flag — independent of status (migration)
  await db`ALTER TABLE sticker_sets ADD COLUMN IF NOT EXISTS on_sale BOOLEAN DEFAULT false`;

  await db`
    CREATE TABLE IF NOT EXISTS background_images (
      id             TEXT PRIMARY KEY,
      category_id    TEXT NOT NULL DEFAULT '',
      category_label TEXT NOT NULL DEFAULT '',
      name           TEXT NOT NULL,
      file           TEXT NOT NULL,
      preview        TEXT DEFAULT '',
      sort_order     INTEGER DEFAULT 0,
      created_at     TIMESTAMPTZ DEFAULT NOW()
    )
  `;
  // Drop old FK-backed category table if it existed, migrate images table
  await db`ALTER TABLE background_images DROP CONSTRAINT IF EXISTS background_images_category_id_fkey`;
  await db`ALTER TABLE background_images ADD COLUMN IF NOT EXISTS category_label TEXT NOT NULL DEFAULT ''`;
  await db`DROP TABLE IF EXISTS background_categories`;

  await db`
    CREATE TABLE IF NOT EXISTS sticker_books (
      id          TEXT PRIMARY KEY,
      title       TEXT NOT NULL,
      tagline     TEXT    DEFAULT '',
      description TEXT    DEFAULT '',
      images      JSONB   DEFAULT '[]',
      price       NUMERIC(10,2) DEFAULT 10.00,
      sort_order  INTEGER DEFAULT 0,
      status      TEXT    DEFAULT 'active',
      created_at  TIMESTAMPTZ DEFAULT NOW()
    )
  `;
  // Sale flag for books — independent of status (migration)
  await db`ALTER TABLE sticker_books ADD COLUMN IF NOT EXISTS on_sale BOOLEAN DEFAULT false`;

  await db`
    CREATE TABLE IF NOT EXISTS feedback (
      id         SERIAL PRIMARY KEY,
      mood       TEXT DEFAULT '',
      mood_label TEXT DEFAULT '',
      topics     JSONB DEFAULT '[]',
      name       TEXT DEFAULT '',
      email      TEXT DEFAULT '',
      message    TEXT NOT NULL,
      anonymous  BOOLEAN DEFAULT false,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `;

  // Seed with static data if the table is empty
  const [{ count }] = await db`SELECT COUNT(*) FROM sticker_sets`;
  if (parseInt(count) === 0) {
    for (let i = 0; i < STICKER_SETS.length; i++) {
      const s = STICKER_SETS[i];
      await db`
        INSERT INTO sticker_sets
          (id, name, tagline, color, image,
           sheet_a_id, sheet_a_name, sheet_a_blurb,
           sheet_b_id, sheet_b_name, sheet_b_blurb,
           sort_order, active)
        VALUES
          (${s.id}, ${s.name}, ${s.tagline}, ${s.color}, ${s.image},
           ${s.sheetA.id}, ${s.sheetA.name}, ${s.sheetA.blurb},
           ${s.sheetB.id}, ${s.sheetB.name}, ${s.sheetB.blurb},
           ${i}, true)
        ON CONFLICT (id) DO NOTHING
      `;
    }
  }
}

export async function getSettings() {
  const db = sql();
  const rows = await db`SELECT key, value FROM settings`;
  const map = Object.fromEntries(rows.map(r => [r.key, r.value]));
  return {
    notification_emails: map.notification_emails ?? '',
    site_password:       map.site_password       ?? '',
    since_order_id:      map.since_order_id      ?? '',
  };
}

export async function updateSettings(updates) {
  const db = sql();
  const allowed = ['notification_emails', 'site_password', 'since_order_id'];
  for (const key of allowed) {
    if (updates[key] !== undefined) {
      if (updates[key] === '') {
        await db`DELETE FROM settings WHERE key = ${key}`;
      } else {
        await db`
          INSERT INTO settings (key, value) VALUES (${key}, ${updates[key]})
          ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
        `;
      }
    }
  }
}

export async function createOrder(order) {
  const db = sql();
  const [row] = await db`
    INSERT INTO orders
      (customer_name, customer_email, customer_address, customer_notes,
       items, subtotal, shipping, total, delivery_method, status, paid, apple_pay)
    VALUES
      (${order.customer_name}, ${order.customer_email}, ${order.customer_address},
       ${order.customer_notes}, ${JSON.stringify(order.items)},
       ${order.subtotal}, ${order.shipping}, ${order.total},
       ${order.delivery_method ?? 'mail'}, ${order.status ?? 'new'},
       ${order.paid ?? false}, ${order.apple_pay ?? false})
    RETURNING id, created_at
  `;
  return row;
}

export async function listOrders() {
  const db = sql();
  return db`SELECT * FROM orders ORDER BY created_at DESC`;
}

export async function getOrder(id) {
  const db = sql();
  const [row] = await db`SELECT * FROM orders WHERE id = ${id}`;
  return row ?? null;
}

// ── Sticker Sets ──────────────────────────────────────────────

function calcDefaultSetPrice(sheetCount) {
  return Math.max(2, sheetCount + 1);
}

function rowToSet(row) {
  // Use the flexible sheets array when populated, fall back to legacy sheet_a/b columns
  let sheets;
  if (Array.isArray(row.sheets) && row.sheets.length > 0) {
    sheets = row.sheets;
  } else {
    sheets = [];
    if (row.sheet_a_id) sheets.push({ id: row.sheet_a_id, name: row.sheet_a_name ?? '', blurb: row.sheet_a_blurb ?? '', image: row.sheet_a_image ?? '' });
    if (row.sheet_b_id) sheets.push({ id: row.sheet_b_id, name: row.sheet_b_name ?? '', blurb: row.sheet_b_blurb ?? '', image: row.sheet_b_image ?? '' });
  }
  const defaultSetPrice = calcDefaultSetPrice(sheets.length);
  return {
    id:           row.id,
    name:         row.name,
    tagline:      row.tagline  ?? '',
    color:        row.color    ?? '#6ddc8a',
    image:        row.image    ?? '',
    sortOrder:    row.sort_order,
    status:       row.status ?? (row.active ? 'active' : 'inactive'),
    priceSheet:   Number(row.price_sheet    ?? 2),
    priceSet:     Number(row.price_set      ?? defaultSetPrice),
    setType:      row.set_type              ?? 'standard',
    pyoPickCount: Number(row.pyo_pick_count ?? 2),
    pyoFreeCount: Number(row.pyo_free_count ?? 1),
    pyoPrice:     Number(row.pyo_price      ?? 4),
    onSale:       Boolean(row.on_sale),
    sheets,
  };
}

export async function listStickerSets() {
  const db = sql();
  const rows = await db`
    SELECT * FROM sticker_sets WHERE status != 'inactive' ORDER BY sort_order ASC, created_at ASC
  `;
  return rows.map(rowToSet);
}

export async function listAllStickerSets() {
  const db = sql();
  const rows = await db`SELECT * FROM sticker_sets ORDER BY sort_order ASC, created_at ASC`;
  return rows.map(rowToSet);
}

export async function getStickerSet(id) {
  const db = sql();
  const rows = await db`SELECT * FROM sticker_sets WHERE id = ${id} AND status IN ('new', 'active', 'retiring_soon')`;
  return rows.length ? rowToSet(rows[0]) : null;
}

export async function upsertStickerSet(set) {
  const db = sql();
  // Build the sheets array — accept explicit sheets or fall back to legacy sheetA/sheetB
  let sheets = set.sheets;
  if (!sheets || sheets.length === 0) {
    sheets = [];
    if (set.sheetA?.id) sheets.push({ id: set.sheetA.id, name: set.sheetA.name ?? '', blurb: set.sheetA.blurb ?? '', image: set.sheetA.image ?? '' });
    if (set.sheetB?.id) sheets.push({ id: set.sheetB.id, name: set.sheetB.name ?? '', blurb: set.sheetB.blurb ?? '', image: set.sheetB.image ?? '' });
  }
  // Mirror first two sheets into legacy columns for backward compat
  const s0 = sheets[0] ?? {};
  const s1 = sheets[1] ?? {};
  const defaultSetPrice = calcDefaultSetPrice(sheets.length);
  const status = set.status ?? (set.active === false ? 'inactive' : 'active');
  const active = status !== 'inactive'; // legacy column, kept in sync
  await db`
    INSERT INTO sticker_sets
      (id, name, tagline, color, image,
       sheet_a_id, sheet_a_name, sheet_a_blurb, sheet_a_image,
       sheet_b_id, sheet_b_name, sheet_b_blurb, sheet_b_image,
       sheets, price_sheet, price_set,
       sort_order, status, active,
       set_type, pyo_pick_count, pyo_free_count, pyo_price, on_sale)
    VALUES
      (${set.id}, ${set.name}, ${set.tagline ?? ''}, ${set.color ?? '#6ddc8a'}, ${set.image ?? ''},
       ${s0.id ?? ''}, ${s0.name ?? ''}, ${s0.blurb ?? ''}, ${s0.image ?? ''},
       ${s1.id ?? ''}, ${s1.name ?? ''}, ${s1.blurb ?? ''}, ${s1.image ?? ''},
       ${JSON.stringify(sheets)}, ${set.priceSheet ?? 2}, ${set.priceSet ?? defaultSetPrice},
       ${set.sortOrder ?? 0}, ${status}, ${active},
       ${set.setType ?? 'standard'}, ${set.pyoPickCount ?? 2}, ${set.pyoFreeCount ?? 1}, ${set.pyoPrice ?? 4}, ${!!set.onSale})
    ON CONFLICT (id) DO UPDATE SET
      name           = EXCLUDED.name,
      tagline        = EXCLUDED.tagline,
      color          = EXCLUDED.color,
      image          = EXCLUDED.image,
      sheet_a_id     = EXCLUDED.sheet_a_id,
      sheet_a_name   = EXCLUDED.sheet_a_name,
      sheet_a_blurb  = EXCLUDED.sheet_a_blurb,
      sheet_a_image  = EXCLUDED.sheet_a_image,
      sheet_b_id     = EXCLUDED.sheet_b_id,
      sheet_b_name   = EXCLUDED.sheet_b_name,
      sheet_b_blurb  = EXCLUDED.sheet_b_blurb,
      sheet_b_image  = EXCLUDED.sheet_b_image,
      sheets         = EXCLUDED.sheets,
      price_sheet    = EXCLUDED.price_sheet,
      price_set      = EXCLUDED.price_set,
      sort_order     = EXCLUDED.sort_order,
      status         = EXCLUDED.status,
      active         = EXCLUDED.active,
      set_type       = EXCLUDED.set_type,
      pyo_pick_count = EXCLUDED.pyo_pick_count,
      pyo_free_count = EXCLUDED.pyo_free_count,
      pyo_price      = EXCLUDED.pyo_price,
      on_sale        = EXCLUDED.on_sale
  `;
}

export async function deleteStickerSet(id) {
  const db = sql();
  await db`DELETE FROM sticker_sets WHERE id = ${id}`;
}

// ── Sticker Books ─────────────────────────────────────────────

function rowToBook(row) {
  return {
    id:          row.id,
    title:       row.title,
    tagline:     row.tagline     ?? '',
    description: row.description ?? '',
    images:      Array.isArray(row.images) ? row.images : [],
    price:       Number(row.price ?? 10),
    sortOrder:   row.sort_order,
    status:      row.status ?? 'active',
    onSale:      Boolean(row.on_sale),
  };
}

export async function listStickerBooks() {
  const db = sql();
  const rows = await db`
    SELECT * FROM sticker_books WHERE status != 'inactive' ORDER BY sort_order ASC, created_at ASC
  `;
  return rows.map(rowToBook);
}

export async function listAllStickerBooks() {
  const db = sql();
  const rows = await db`SELECT * FROM sticker_books ORDER BY sort_order ASC, created_at ASC`;
  return rows.map(rowToBook);
}

export async function getStickerBook(id) {
  const db = sql();
  const rows = await db`SELECT * FROM sticker_books WHERE id = ${id} AND status IN ('new', 'active', 'retiring_soon')`;
  return rows.length ? rowToBook(rows[0]) : null;
}

export async function upsertStickerBook(book) {
  const db = sql();
  await db`
    INSERT INTO sticker_books (id, title, tagline, description, images, price, sort_order, status, on_sale)
    VALUES
      (${book.id}, ${book.title}, ${book.tagline ?? ''}, ${book.description ?? ''},
       ${JSON.stringify(book.images ?? [])}, ${book.price ?? 10},
       ${book.sortOrder ?? 0}, ${book.status ?? 'active'}, ${!!book.onSale})
    ON CONFLICT (id) DO UPDATE SET
      title       = EXCLUDED.title,
      tagline     = EXCLUDED.tagline,
      description = EXCLUDED.description,
      images      = EXCLUDED.images,
      price       = EXCLUDED.price,
      sort_order  = EXCLUDED.sort_order,
      status      = EXCLUDED.status,
      on_sale     = EXCLUDED.on_sale
  `;
}

export async function deleteStickerBook(id) {
  const db = sql();
  await db`DELETE FROM sticker_books WHERE id = ${id}`;
}

export async function updateStickerBookOrder(id, sortOrder) {
  const db = sql();
  await db`UPDATE sticker_books SET sort_order = ${sortOrder} WHERE id = ${id}`;
}

// ── Orders ────────────────────────────────────────────────────

export async function updateOrder(id, fields) {
  const db = sql();
  const { status, notes, paid, apple_pay } = fields;
  if (status !== undefined && notes !== undefined) {
    await db`UPDATE orders SET status = ${status}, notes = ${notes} WHERE id = ${id}`;
  } else if (status !== undefined) {
    await db`UPDATE orders SET status = ${status} WHERE id = ${id}`;
  } else if (notes !== undefined) {
    await db`UPDATE orders SET notes = ${notes} WHERE id = ${id}`;
  }
  if (paid !== undefined) {
    await db`UPDATE orders SET paid = ${paid} WHERE id = ${id}`;
  }
  if (apple_pay !== undefined) {
    await db`UPDATE orders SET apple_pay = ${apple_pay} WHERE id = ${id}`;
  }
}

export async function updateStickerSetOrder(id, sortOrder) {
  const db = sql();
  await db`UPDATE sticker_sets SET sort_order = ${sortOrder} WHERE id = ${id}`;
}

export async function saveFeedback(data) {
  const db = sql();
  const [row] = await db`
    INSERT INTO feedback (mood, mood_label, topics, name, email, message, anonymous)
    VALUES (
      ${data.mood ?? ''},
      ${data.mood_label ?? ''},
      ${JSON.stringify(data.topics ?? [])},
      ${data.name ?? ''},
      ${data.email ?? ''},
      ${data.message},
      ${data.anonymous ?? false}
    )
    RETURNING id, created_at
  `;
  return row;
}

export async function listFeedback() {
  const db = sql();
  return db`SELECT * FROM feedback ORDER BY created_at DESC`;
}

// ── Background images ──────────────────────────────────────────────────────────

export async function listBackgroundImages() {
  const db = sql();
  return db`SELECT * FROM background_images ORDER BY category_id ASC, sort_order ASC, created_at ASC`;
}

export async function createBackgroundImage(img) {
  const db = sql();
  await db`
    INSERT INTO background_images (id, category_id, category_label, name, file, preview, sort_order)
    VALUES (${img.id}, ${img.category_id}, ${img.category_label}, ${img.name}, ${img.file}, ${img.preview ?? ''}, ${img.sort_order ?? 0})
  `;
}

export async function deleteBackgroundImage(id) {
  const db = sql();
  await db`DELETE FROM background_images WHERE id = ${id}`;
}

export async function updateBackgroundImageName(id, name) {
  const db = sql();
  await db`UPDATE background_images SET name = ${name} WHERE id = ${id}`;
}
