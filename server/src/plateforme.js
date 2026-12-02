// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Stella Caltagirone — My Pilot Personal Edition
// Ce dont le stockage (db.js) a besoin de la plateforme : la base SQLite, le système de fichiers,
// le hasard et SHA-1. Ici, Node.js. L'application Android sert à la place android/web/plateforme.js,
// qui fournit la même interface au-dessus de la base SQLite du téléphone : db.js est ainsi le même
// code partout.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export { DatabaseSync, fs, path };
export const aleatoireHex = octets => crypto.randomBytes(octets).toString('hex');
export const sha1Hex = texte => crypto.createHash('sha1').update(texte).digest('hex');
