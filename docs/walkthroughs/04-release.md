# Reproduce the hosted checks

1. Check out the tag and run `npm run bootstrap`. The [workflow](../../.github/workflows/release.yml) pins the source and Node patch release.
2. Run `npm run acceptance -- .evidence` followed by `npm run verify -- .evidence`. The [evidence tool](../../tools/evidence.mjs) checks source input hashes and recomputes independent outcomes before trying semantic mutations.
3. Download the package and `SHA256SUMS` from the release into one directory. Run `shasum -a 256 -c SHA256SUMS` after downloading all listed assets.
4. Use [the isolated installer smoke](../../tools/smoke-install.sh) on the downloaded package. It plays the operator demo and replays all three fixtures. No dependency registry is needed for installation.
