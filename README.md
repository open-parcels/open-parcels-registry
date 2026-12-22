# open-parcels-registry

The registry of [open-parcels](https://github.com/open-parcels/open-parcels): the **verified**
providers, themes and consumers, reviewed by the maintainers and pinned per version, and the
**blocklist**. Every open-parcels server reads the signed `index.json` built from this repository
(decision record 0002 §2.6 in the server repository), unless its owner switched remote installs
off (`OPENPARCELS_PROVIDERS_REMOTE=false`): then it fetches nothing and installs nothing from git.

## Layout

| Path | What |
|---|---|
| `providers/<id>.json` | One verified entry: provider, theme or consumer (`kind`), its repository, folder and reviewed versions |
| `blocklist.json` | Blocked repositories, ids and digests, for every tier |
| `keys/allowed_signers` | The SSH keys allowed to sign the index (the server embeds them too) |
| `index.json`, `index.json.sig` | Generated: everything above, flattened, and its SSH signature |
| `scripts/` | `build-index.mjs` (checks every entry as the server does), `index-schema.mjs` (those checks) and its test, `sign-index` |

## An entry

```json
{
  "id": "hermes_de",
  "kind": "provider",
  "name": "Hermes Germany",
  "repository": "https://github.com/example/op-hermes",
  "path": "providers/hermes_de",
  "owners": ["example"],
  "versions": [
    {
      "version": "1.4.2",
      "commit": "<full 40-character commit SHA>",
      "reviewed": "2026-11-23",
      "reviewer": "Bluscream",
      "sha256": { "manifest": "<64 hex>", "code": "<64 hex>" }
    }
  ]
}
```

`sha256` holds the SHA-256 of the reviewed manifest and code (`provider.mjs` or `consumer.mjs`)
at that commit (`git show <commit>:<path>/provider.mjs | sha256sum`). Providers and consumers
need it: a server installs verified code only when the files it downloads have exactly these
hashes, so a raw host serving other bytes for the commit is refused. Themes carry no code.

The newest version comes first. Removing a version only stops new installs of it: servers that
already run it keep it, still marked verified, and keep it through auto-update. To take a version
away from those servers too, add a blocklist entry for it (below).

## The blocklist

```json
{ "repo": "github.com/evil-example/op-dhl-plus", "versions": "*", "severity": "critical",
  "reason": "Sends stored DHL credentials to a third-party host.", "added": "2026-11-23" }
```

Match by `repo` (host/owner/repo), `id` or `digest`. `severity`: `hidden` (not listed),
`block` (not installable), `critical` (not installable; installed copies are disabled).

## Review (verified tier)

1. The author opens a pull request with `providers/<id>.json` or a new version in it.
2. The reviewer reads the diff between the previously pinned commit and the new one, against the
   checklist: every network host justified, no `*` host, secrets used only towards the declared
   hosts, no obfuscated or dynamically loaded code, made-up fixtures only, email rules with
   test vectors.
3. The owner merges, then signs the index locally.

## Signing

On the owner's machine, never in CI:

```sh
scripts/sign-index ~/.config/open-parcels-registry/registry-1
git add index.json index.json.sig && git commit && git push
```

`sign-index` builds the index first and signs nothing when an entry or the blocklist breaks a rule
the server applies (`scripts/index-schema.mjs` mirrors `indexSchema` in the server's
`server/src/installs/registry.ts`; change both together). Without a key at hand,
`node scripts/build-index.mjs` builds and checks only, `node scripts/build-index.mjs --check` checks
the committed `index.json`, and `node --test scripts/*.test.mjs` tests the checks.

The index is valid for 180 days (`expires`, printed by every build and check, with a warning once
fewer than 30 days are left); a server keeps using a stale index with a notice, so sign a new one
before that date. Servers trust the keys they embed; a new key ships with a server release.

## Not here: the official providers

The official providers (`open-parcels/open-parcels-providers`) are not in the image: a fresh
server downloads them on its first start as one package signed with the same key (under its own
signature namespace, `open-parcels-package`), and they are not listed here. Third-party
repositories become discoverable as **community** providers with the GitHub topic `open-parcels-provider`; this registry is how one becomes **verified**.

## GitHub Actions

Workflows never run under this account; none is added.

## Licence

Public domain ([The Unlicense](LICENSE)).
