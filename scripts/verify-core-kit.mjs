// Qualified producer-pin helper. It verifies only the trusted source, review
// provenance and manifest digest, then delegates complete inventory/notices
// checks to the unchanged Sheet tests/kit.mjs. This never claims product PASS.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchCoreKit } from './core-kit-fetch.mjs';

// Every receipt is bound to one tested artifact. Adding a successor requires
// review of its exact producer handback and artifact review; a URL pattern or
// self-consistent lock file is not qualification evidence. Keep the previous
// tuple for an explicit rollback, never mix receipts between qualified kits.
const qualifiedArtifacts = [
  {
    // The immutable snapshot's release receipt binds its manifest to Work main CI.
    sourceCommit: 'a98329572cdbba93a27777ef77d9c1b90c3a6a88',
    artifactManifestSha256: '456e46be357c20b472298f86170b7d0997ef7141a67df9f245e92df4d4487d2a',
    review: 'https://github.com/nurockplayer/tachiko-work/releases/tag/core-kit-a98329572cdbba93a27777ef77d9c1b90c3a6a88',
    handback: 'https://github.com/nurockplayer/tachiko-work/releases/tag/core-kit-a98329572cdbba93a27777ef77d9c1b90c3a6a88',
  },
  {
    // The immutable snapshot's release receipt binds its manifest to Work main CI.
    sourceCommit: 'facad51e30d7744a8b705ce7adf1bc7dadc6cbf5',
    artifactManifestSha256: '788a5ae8559f86def8eaa6193483c4d5e52e2e176bbe009607744911c4b59cba',
    review: 'https://github.com/nurockplayer/tachiko-work/releases/tag/core-kit-facad51e30d7744a8b705ce7adf1bc7dadc6cbf5',
    handback: 'https://github.com/nurockplayer/tachiko-work/releases/tag/core-kit-facad51e30d7744a8b705ce7adf1bc7dadc6cbf5',
  },
  {
    // The immutable snapshot's release receipt binds its manifest to Work main CI.
    sourceCommit: '64f201e24214a8067655fdbfcc2a5a37d3b317d0',
    artifactManifestSha256: 'b5d91cfe7a77aa0f6e3d1bf47ea271954f66e8c33fd80cbe92bc60c4d7c8d132',
    review: 'https://github.com/nurockplayer/tachiko-work/releases/tag/core-kit-64f201e24214a8067655fdbfcc2a5a37d3b317d0',
    handback: 'https://github.com/nurockplayer/tachiko-work/releases/tag/core-kit-64f201e24214a8067655fdbfcc2a5a37d3b317d0',
  },
  {
    // The Work 64f201e2 vendoring commit records both exports.
    sourceCommit: '64f201e24214a8067655fdbfcc2a5a37d3b317d0',
    artifactManifestSha256: 'e9ed186683b1cdc34c84bb83c91b8855c0c307ab0d9e7a3a591780057840b6f7',
    review: 'https://github.com/nurockplayer/tachiko-sheet/commit/048fa02815500c9bc2c5cdb67203dfd0549e2610',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/commit/048fa02815500c9bc2c5cdb67203dfd0549e2610',
  },
  {
    // Work #1220 and #1226 re-pin. The vendoring commit records both exports.
    sourceCommit: '8c4ec9752ab9be4f71eab9d3837f5761faf20ad3',
    artifactManifestSha256: '64b5b872dfde77314b66b570b54ac0249304739256e4b852948d24dc1b8fbc1e',
    review: 'https://github.com/nurockplayer/tachiko-sheet/commit/61458810c40d2270f87846dc85e06b6e8fe0bd5c',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/commit/61458810c40d2270f87846dc85e06b6e8fe0bd5c',
  },
  {
    // Work #1200, #1203 and #1202 re-pin. The vendoring commit records both exports.
    sourceCommit: '3e5d01aa2797b76cc57004317184e5b9e5bf54b0',
    artifactManifestSha256: '6dfee6a273d44138824de99a0509c19e419bc172f8e934fee6dcd9c2aaf7a986',
    review: 'https://github.com/nurockplayer/tachiko-sheet/commit/ab99074ecce0fbdf8c7b1ed0199bebe490d7c6d3',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/commit/ab99074ecce0fbdf8c7b1ed0199bebe490d7c6d3',
  },
  {
    // Work #1197 re-pin. The vendoring commit records both exports.
    sourceCommit: '4188afd09c09ea398e733c848cee89077d2b1515',
    artifactManifestSha256: '9ff034ba7cdabf7bc15537a120deb2f777ab43d13a1452d6b3e050036b00bd65',
    review: 'https://github.com/nurockplayer/tachiko-sheet/commit/b1188c22ad38a9709373b57b342cf01b9a4fd9ac',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/commit/b1188c22ad38a9709373b57b342cf01b9a4fd9ac',
  },
  {
    // Work #1195, #1193 and #1192 re-pin. The vendoring commit records both exports.
    sourceCommit: '7fcb50cbe6e724401e3ff07c083a8cb0c84e1c11',
    artifactManifestSha256: 'cf9fb418acaed44de54b27051b5f960d51a7c2385fc6efa3e2951e6a42a77f5a',
    review: 'https://github.com/nurockplayer/tachiko-sheet/commit/caf7d4ceec9b0badc2ac7d0c4ef5ffe40689f2a4',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/commit/caf7d4ceec9b0badc2ac7d0c4ef5ffe40689f2a4',
  },
  {
    // Work #1136, #1138 and #1135 re-pin. The vendoring commit records both exports.
    sourceCommit: '5a2cf7189b0529145cb9a6b999b9926b8f2866eb',
    artifactManifestSha256: 'b0a5ee2f714963d09b25ec9e813e4d97d41c43075e1bd4493ec40a07567c0a55',
    review: 'https://github.com/nurockplayer/tachiko-sheet/commit/42659bf85a30fb2cffbd5037505410905d8b30fa',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/commit/42659bf85a30fb2cffbd5037505410905d8b30fa',
  },
  {
    // Work #1107 release re-pin. The producer export is recorded on #246.
    sourceCommit: 'd59b62380432080f833e2a87068c33b2255452d9',
    artifactManifestSha256: '80d7aa81e7780d68782defa02542b22af2e090bea7a8433242bc658c7d9c8eb6',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-7271454093',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-7271454093',
  },
  {
    // Work #1095 release re-pin. The producer export is recorded on #246.
    sourceCommit: '246e4d587d417ffed742d7563c1acb5b2fff0cd8',
    artifactManifestSha256: 'cb12fca82abfd625b5c739860396184c960f5af0a4aeb9f6f7c45d58998f948e',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-7268800757',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-7268800757',
  },
  {
    // Work #1015, #1016 and #1024 re-pin. The producer export is recorded on #246.
    sourceCommit: 'ac719ae7b0148d2fe17c15f7ca18ff75513c0cbe',
    artifactManifestSha256: '4584a7bf788131e5545ab58633dfe64da2641910cd71e8351265999cac5d56b8',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-7239807533',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-7239807533',
  },
  {
    // Work #1002, #978 and #979 re-pin. The producer export is recorded on #246.
    sourceCommit: '0b12f8b332d54d7b0825be4ccb21671f4ab87223',
    artifactManifestSha256: 'c8de49ecdb8e035e5e247b1c044a27352528fb80cc59ad0d01e8366296ed0315',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-7229948512',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-7229948512',
  },
  {
    // Work #973, #974, #975 and #965 re-pin. The producer export is recorded on #246.
    sourceCommit: '44f36dc7aa114cdc9c170e77336f946e2cc72b09',
    artifactManifestSha256: 'fb8f46a0e5d0ec2c1b7439a9191026f4cf2054e5b7ae081fd11ec3772157cebc',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-7225056477',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-7225056477',
  },
  {
    // Work #948 XLSX open performance re-pin. Byte-identical exports recorded on #246.
    sourceCommit: '2565365c6bb5252776ecf1c1fc3fe96bb81aafbe',
    artifactManifestSha256: '21cb67c25c3658c065a5837feafc2fcfe99203419f43a721a82c529b8edde96d',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-7191047481',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-7191047481',
  },
  {
    // Work #943 re-pin, with byte-identical exports recorded on #246.
    sourceCommit: '4fc0636106831df936e416a70fb90ad6b665b085',
    artifactManifestSha256: '3825c82840455fc4721512dd7c2b28d83d32b0cb27e89d7a70bad0da54a63bb3',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-7171449602',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-7171449602',
  },
  {
    // Work #937 re-pin. The handback identifies the exported bytes for the Sheet review gate.
    sourceCommit: '23c5e03e55562917de1eb74c492a72edf04dea35',
    artifactManifestSha256: '2171e66653da00794f2cfabc4d945f763c8beda1c23ff8e7326a3e58872dcf3c',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-7133692227',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-7133692227',
  },
  {
    // Re-pin: two clean detached exports match; producer receipt on #246.
    // PR #590 owns the review gate; adopts blank worksheet entry for #305 rows 02/03.
    sourceCommit: '51eab693a6cde0955e7f3bd1eea3dcbe45a3a5f7',
    artifactManifestSha256: 'bd62dfa2d298cd9078d22b76a7b36bc8ca4ec83ffb834f4b61547c40e5883d98',
    review: 'https://github.com/nurockplayer/tachiko-sheet/pull/590',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-7113009096',
  },
  {
    // Re-pin: two clean detached exports match; producer receipt on #246.
    // PR #577 owns the review gate; blank workbooks and positional writes are not adopted.
    sourceCommit: 'e28ac837e39924b4dd3c674f8bb04a4d45e54330',
    artifactManifestSha256: 'd7b496c267398cc6cb9c3949340f7565972cc74887bfe062d3a3ecb5633f4799',
    review: 'https://github.com/nurockplayer/tachiko-sheet/pull/577',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-7078657290',
  },
  {
    // Re-pin: two clean detached exports match; producer receipt on #246.
    // PR #577 owns the review gate; new UI capabilities and export host metadata are not adopted.
    sourceCommit: '063b0bf45a0fac44887640f00801769bb82167c7',
    artifactManifestSha256: '61b76c4920847abef8dc0844223293a7a50cb049d9133a545263b76237924a34',
    review: 'https://github.com/nurockplayer/tachiko-sheet/pull/577',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-7078356434',
  },
  {
    // Re-pin: two clean detached exports match; producer receipt on #246.
    // PR #562 owns the review gate; export companion and inspect import mapping are not adopted.
    sourceCommit: '2215c25bf97881e878ffcf9f092fdaa52decc9e1',
    artifactManifestSha256: 'e5afdd0ced2715af56d2ea07e308c16bd91488f49a038e1e9589751fce7d2d4a',
    review: 'https://github.com/nurockplayer/tachiko-sheet/pull/562',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-7069839522',
  },
  {
    // Re-pin: two clean detached exports match; producer receipt on #246.
    // PR #514 owns the review gate; row ranks, InsertRow position and range selection statistics are not adopted.
    sourceCommit: 'f5d3b2b59d695d95244b21647cc53bf4b302de9c',
    artifactManifestSha256: '083ddbe71bcf4f2c3dbc88754c4abc5894ece99af7305678afb024f2d9690359',
    review: 'https://github.com/nurockplayer/tachiko-sheet/pull/514',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-7053682675',
  },
  {
    // Re-pin: #246 records the producer handback; PR #507 carries the independent review.
    // Sheet retains lifecycle import_metadata; result is not adopted.
    sourceCommit: '38696aa013c03b8d28e732c7d1214daafc7e418e',
    artifactManifestSha256: 'e58a5dcb3abdf6359fd5dca151da1030dbbde209626d3cbbf0cababc688b2807',
    review: 'https://github.com/nurockplayer/tachiko-sheet/pull/507',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6964160940',
  },
  {
    // Re-pin: #246 records the producer handback; PR #476 carries the independent review.
    // move_cells is not adopted in the UI.
    sourceCommit: 'e434dc383db3d7ca819f9b8009fb00139fadcfca',
    artifactManifestSha256: '1161383c79fa2b606647dca3d5f0e4a8994e3ef5de780c20957d3b81fb5f7f84',
    review: 'https://github.com/nurockplayer/tachiko-sheet/pull/476',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6928949395',
  },
  {
    // Two clean detached exports match; producer receipt on #246.
    // querySelectionStatistics is not adopted in the UI.
    sourceCommit: 'a5348952d295df3ab4e15ddc4a9f12f17110a84a',
    artifactManifestSha256: '80ec2fd66d7b758d14121090702bad22e681df51a17dd5531983fc0c19698fef',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6881940538',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6881940538',
  },
  {
    // Two clean detached exports match; producer receipt on #246.
    sourceCommit: '2da87c09c7f7d4fca3ac89c7459ecceb86ad4c0d',
    artifactManifestSha256: '69b6ef6e7a243c7226463c9981925ff6757234b6bdece08cc5a38c1d0cba30f0',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6857290776',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6857290776',
  },
  {
    // Re-pin: two clean detached exports match byte for byte. PR #374
    // carries the inventory and independent review; new methods are not adopted.
    sourceCommit: '4fcb06c359d8267f2b611884991da92d7146c630',
    artifactManifestSha256: 'c96674f9889814cf45196f8f0e78f23c5cb519d5b2587f3f6c4fc11b6aa329c3',
    review: 'https://github.com/nurockplayer/tachiko-sheet/pull/374',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/pull/374',
  },
  {
    // Re-pin: two clean detached exports match byte for byte. PR #363
    // carries the inventory and independent review; working size is not adopted.
    sourceCommit: '5f2b0718f5e62eb29ddd0aa1db9634a74df14404',
    artifactManifestSha256: 'e49f0fd20d45316b8945a937d34a72aab86e84edabd16cc9a348de58cfd68d9e',
    review: 'https://github.com/nurockplayer/tachiko-sheet/pull/363',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/pull/363',
  },
  {
    // Re-pin (Work #662 formula limit 256; #663 new rows in a calculated column
    // calculate by themselves; #674 change_column_type; #677 typed import capacity
    // limit): two clean detached lead exports match byte for byte; receipt with inventory on #246.
    sourceCommit: '71032325756b2b448cbef58f7ead47d29683565c',
    artifactManifestSha256: 'ffb76ab60b09cc617db5caf271532235cc552c0d108fbfa19877173ee69beb7c',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6692018212',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6692018212',
  },
  {
    // Re-pin (Work #653 translateA1Formula leaves column rules to the commit;
    // #646/#644 same-row relative A1 on XLSX import and export): two clean
    // detached lead exports match byte for byte in all 25 files; receipt with inventory on #246.
    sourceCommit: '6fcc2ab47aed933ce976b735962b6eb73d94811e',
    artifactManifestSha256: '98894a1381a616f0debdf031fd50a1729356d18de333c7eb90999c7d17388477',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6667794597',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6667794597',
  },
  {
    // Re-pin (Work #642 read-only translateA1Formula; #636/#639/#640 import
    // capacity, over-limit messages, ST_Xstring escapes): two clean detached
    // lead exports match byte for byte in all 25 files; receipt with inventory on #246.
    sourceCommit: 'eb79def2a12b1a3a88bc2fceafdf8cb7e4a0636d',
    artifactManifestSha256: '9c17ecd996ca4cd3877201689abb75fee3c5f6436b51786c64493604c390cdb5',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6640826233',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6640826233',
  },
  {
    // Re-pin (Work #632 native XLSX export writes formulas with cached values,
    // #634 imported MIN/MAX over blank optional cells): two clean detached lead
    // exports match byte for byte in all 25 files; receipt with inventory on #246.
    sourceCommit: '6172a53f24c4748a0f2cbafc4452e1e6ddb36bb0',
    artifactManifestSha256: '58b8b1a13b6b57ff48a87045c26019adcbe5b09b9b5dcc0c0f753cc64bc1b5f0',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6614366038',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6614366038',
  },
  {
    // Re-pin (Work #625 kept calculated values for formulas Tachiko cannot
    // calculate, #628/#630 circular-reference memory): two clean detached lead
    // exports match byte for byte in all 25 files; receipt with inventory on #246.
    sourceCommit: 'fae5c79c9eb35822661ba108ccf649f8f1af896b',
    artifactManifestSha256: '812b4d581dbbf6fe939cc1b977406bf3c952d29bc7376a20c517249210fc02d3',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6572034066',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6572034066',
  },
  {
    // Re-pin (Work #621 XLSX header/Total rows, #620 currency input, #623
    // currency formats, #626 kit layout types): two clean detached lead
    // exports match byte for byte in all 25 files; receipt with inventory on #246.
    sourceCommit: 'f64d94b665e37e154cea54d18affcf60faa41283',
    artifactManifestSha256: '67070020c839cac8b10b9273679eea939b2f42dff1181ff58cfd3c57d1dad994',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6563144516',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6563144516',
  },
  {
    // Re-pin (Work #614 grouped totals, #616 built-in General number format):
    // two clean detached lead exports match byte for byte in all 25 files;
    // receipt with inventory on #246.
    sourceCommit: '3737adfc4fa1261ffa038857b29e2420dce0b3b8',
    artifactManifestSha256: '6f0f934a29f383fdfda1c8bad1d1c5595efc1d55817da35e85288ec00fd9ab32',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6542826094',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6542826094',
  },
  {
    // Re-pin (Work #611 Date and Yes/No columns in imports over 64 rows):
    // two clean detached lead exports match byte for byte in all 25 files;
    // receipt with inventory on #246.
    sourceCommit: 'fac94ef3942c10b287b7f9df9463c1a694ee1fad',
    artifactManifestSha256: '40975bb8ca37df8a3e8b1d4675e8d4605900e1b8c1398945988ce16aadf19853',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6539180987',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6539180987',
  },
  {
    // Re-pin (Work #606 optional Date/Yes-No stay native / #607 totals over
    // named rows / #608 duplicate column names): two clean detached lead
    // exports match byte for byte in all 25 files; receipt with inventory on #246.
    sourceCommit: 'e618d0a558e7cb891a5d72413f1293b2bc92b81a',
    artifactManifestSha256: '4bfad33ab87303a42b4ac365c7683dfd9a98314ef340057aa25fce7a7b210792',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6523852201',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6523852201',
  },
  {
    // Re-pin (Work #603 R4a column order / #604 typed rule refusals for
    // formulas): two clean detached lead exports match byte for byte in all
    // 25 files; receipt with inventory on #246.
    sourceCommit: '4f6f26f39db69144d4904eb114ba302f0798e399',
    artifactManifestSha256: '22f2e05351ae69a4d6f28afcc116704b1eefe678d415844a08bb28845d7b6f3d',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6515723541',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6515723541',
  },
  {
    // Re-pin (Work #595/#596/#597/#600 R1): two clean detached lead exports
    // match byte for byte in all 25 files; receipt with inventory on #246.
    sourceCommit: '93efefee5383beda4cf12e1d2120767614636ab3',
    artifactManifestSha256: '94733395071c0ced890ccab25733c5743ee9baa43875c2270c431fb68e80830c',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6486590241',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6486590241',
  },
  {
    // Re-pin (Work #589 R2 / #592 A-05): two clean detached lead exports
    // match byte for byte in all 25 files; receipt with inventory on #246.
    sourceCommit: '7b0b4227af036dfea401021ecce81af88e8810cb',
    artifactManifestSha256: '85e8070a5bace3e607071d2047a8fc2266b216453d8ce59593ac8417b0c0d3d7',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6450334873',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6450334873',
  },
  {
    // Re-pin (Work #587/#588/#575/#590/#591): two clean detached lead exports
    // match byte for byte in all 25 files; receipt with inventory on #246.
    sourceCommit: '770dcf17d3e0dde97a3df90285bf78d708467c91',
    artifactManifestSha256: '17f76cf8537f4b6aed96afa80e632f3369daab3d45c1f49b94cc91bc08b50484',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6423949352',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6423949352',
  },
  {
    // Combined re-pin (Work #574/#580/#576/#583/#585/#586): two clean detached lead exports
    // match byte for byte in all 25 files; receipt with inventory on #246.
    sourceCommit: 'aac49a08da4b23a94f0279f01835c43a8596ccc9',
    artifactManifestSha256: 'b4c9ff7f8671a6ebd59bcb63457837f354e0ba1802b2ec8ec046ac043affb0e1',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6407076552',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/246#issuecomment-6407076552',
  },
  {
    // #227 Rename: separate clean detached writer/lead builds; docs/227-rename-kit-handback.md.
    sourceCommit: '4e51942a6b8c83bb691bef4308b264d9104a18a5',
    artifactManifestSha256: 'd4c4bb7da05f906075bd93ecb99c1a4b64d348d0ed7130f3ce1b5f37c2a111b8',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/227#issuecomment-6292194963',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/227#issuecomment-6292194963',
  },
  {
    // #228 successor: independent clean writer/lead builds; docs/228-kit-handback.md.
    sourceCommit: '375da29f7c67ed74bace7d214ef23716d2e2237b',
    artifactManifestSha256: '43910ca78d2ac037215770a97f0bf4dc88d4114bbfa6b2ce5e64c868ddd075e3',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/228#issuecomment-6288021040',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/228#issuecomment-6288021040',
  },
  {
    // #228: separate clean detached writer/lead builds match; docs/228-kit-handback.md.
    sourceCommit: 'd0198466f0f6c1c2cac144e30ad9a20de119d7e6',
    artifactManifestSha256: 'b839f53f8196a182924e93a568fb4aa3bf305a83bf82215ec4dd6f1a38b4995a',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/228#issuecomment-6281604909',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/228#issuecomment-6281604909',
  },
  {
    // #225 / PR #226 inventory repair. Independent lead reproduction receipt;
    // writer byte identity and clean detached source proof: docs/225-kit-handback.md.
    sourceCommit: '353c6e948b78eeee07f6e77bd350a54070c1c280',
    artifactManifestSha256: 'a680af0a7f230b84e735fa2075360362c510139b49d5021f0101498c0d1268c3',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/225#issuecomment-6273009850',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/225#issuecomment-6273009850',
  },
  {
    // #225 producer. Independent lead reproduction receipt; writer byte identity
    // and clean detached source proof are recorded in docs/225-kit-handback.md.
    sourceCommit: '4e6b2c9d6aec069a0f5291fa0a1298d9fa095b6f',
    artifactManifestSha256: 'fd7d2655b53655a8022ecd0bcba0f8cd80dac43bc8fb1f7a59d3c68868abe180',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/225#issuecomment-6267426558',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/225#issuecomment-6267426558',
  },
  {
    // #215 producer. The existing lead receipt records acquisition and the
    // independent build; the writer's byte-identity proof is in docs/215-kit-handback.md.
    sourceCommit: '3d071dafc3166cd490b9ac03a67a7f4ec5dbafcf',
    artifactManifestSha256: 'a1c0a40798d541b620d6afe1a6bfd6671622ab39026d87ab00e2eb1596a721d7',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/215#issuecomment-6256396104',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/215#issuecomment-6256396104',
  },
  {
    // #199 producer. Review = the lead's independent byte-identical artifact
    // reproduction from a clean Work checkout; handback = the writer's acquisition.
    sourceCommit: 'abc2be6c5813771ea7b6c5b4a3292e9c72396b33',
    artifactManifestSha256: 'a98552ac69c9a33005f89d72b997a9b3afc0409937b217947e23e93e95ebe38f',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/199#issuecomment-6201033802',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/199#issuecomment-6200958431',
  },
  {
    // #197 producer. Review = the lead's independent byte-identical artifact
    // reproduction from a clean Work checkout; handback = the writer's acquisition.
    sourceCommit: 'd5dc6b8b48b14623f4acacd414c660f91b002e2f',
    artifactManifestSha256: '0e021a9ca97b2b8a599f941f26db9bc8a8d86e9b169b871facb6f215c2b5d603',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/197#issuecomment-6186306547',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/197#issuecomment-6186203372',
  },
  {
    // #195 producer. Review = the lead's independent byte-identical artifact
    // reproduction from a clean Work checkout; handback = the writer's acquisition.
    sourceCommit: '16545c55e49dfb4de5b55fd46e2260fd82ff4a58',
    artifactManifestSha256: '41f452f2d24d022e650124c27ad5bbc82865a1ee56f7bf86c5043228a31c07a7',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/195#issuecomment-6183108676',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/195#issuecomment-6182811855',
  },
  {
    sourceCommit: '518aaa55e046a4e4676b4d5e05d8189c4c6343fe',
    artifactManifestSha256: 'ae82d68592b73ac5da4f72fe9242833f2e9ba15e93480fac01d5d7751b86125b',
    review: 'https://github.com/nurockplayer/tachiko-work/pull/369#issuecomment-5645924065',
    handback: 'https://github.com/nurockplayer/tachiko-work/pull/369#issuecomment-5643542471',
  },
  {
    sourceCommit: '40d01a45e4b24ff4652dad18662d29c9cbab86a8',
    artifactManifestSha256: 'b85f9c23906ae42f7210020b9ddd4309a85ef496bf3d48c5f8a014f13c947def',
    review: 'https://github.com/nurockplayer/tachiko-work/pull/496#issuecomment-6083244797',
    handback: 'https://github.com/nurockplayer/tachiko-work/issues/495#issuecomment-6083365325',
  },
  {
    // Same source, rebuilt by Work's exporter on macOS (different toolchain,
    // different WASM bytes). Qualified on its own evidence; this is the
    // artifact Sheet ships.
    sourceCommit: '40d01a45e4b24ff4652dad18662d29c9cbab86a8',
    artifactManifestSha256: 'c5aa4b672f53a62de98f748f449602a62f26a6b1efdc2e66e5ec1adddc0bb035',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/150#issuecomment-6104794113',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/150#issuecomment-6104780673',
  },
  {
    sourceCommit: 'b1560ab4331847557f04dfd6833fbffcabfc1169',
    artifactManifestSha256: '94396e8fcd8cea32a4d120ca9087e0dde5bdd4adf2389f370eb1d6b96a2ff28a',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/160#issuecomment-6128045548',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/160#issuecomment-6128045548',
  },
  {
    sourceCommit: 'd60fc65bc0e6b78ceab5ddeff9afbc241f42fc1e',
    artifactManifestSha256: 'a374ba5d043b3e534f90ab1c34c5076bc8c05822eac3deddb737448d6af605b1',
    review: 'https://github.com/nurockplayer/tachiko-sheet/issues/131#issuecomment-6149346076',
    handback: 'https://github.com/nurockplayer/tachiko-sheet/issues/131#issuecomment-6149346076',
  },
];

export function validateCoreKitProvenance(lock) {
  if (lock?.schema !== 'tachiko-sheet-core-kit-lock-v1' ||
      lock.sourceRepository !== 'nurockplayer/tachiko-work' ||
      lock.entry !== 'experimental-client.js') {
    throw new Error('core-kit.lock.json schema, source repository or public entry is not qualified.');
  }
  if (lock.qualificationStatus !== 'qualified producer pin; product acceptance separate') {
    throw new Error('core-kit.lock.json must record the qualified producer pin with product acceptance separate.');
  }
  const qualified = qualifiedArtifacts.find((artifact) =>
    artifact.sourceCommit === lock.sourceCommit &&
    artifact.artifactManifestSha256 === lock.artifactManifestSha256);
  if (!qualified) {
    throw new Error('core-kit.lock.json source and manifest must identify one qualified artifact.');
  }
  const artifactReview = lock.qualificationArtifactReview;
  if (artifactReview?.sourceCommit !== lock.sourceCommit ||
      artifactReview?.artifactManifestSha256 !== lock.artifactManifestSha256 ||
      artifactReview?.url !== qualified.review) {
    throw new Error('core-kit.lock.json artifact review must match the pinned source, manifest and canonical review URL.');
  }
  if (lock.qualificationHandback !== qualified.handback) {
    throw new Error(`Unexpected qualification handback source: ${lock.qualificationHandback}`);
  }
}

export async function verifyCoreKit() {
  const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
  const lockPath = process.env.WORK_CORE_KIT_LOCK ?? path.join(root, 'core-kit.lock.json');
  const lock = JSON.parse(await readFile(lockPath, 'utf8'));
  validateCoreKitProvenance(lock);
  if (!process.env.WORK_CORE_KIT && !process.env.WORK_CORE_KIT_LOCK) await fetchCoreKit(root);
  const artifactReview = lock.qualificationArtifactReview;
  const kit = path.resolve(process.env.WORK_CORE_KIT ?? path.join(root, lock.defaultKit));
  const manifestPath = path.join(kit, 'artifact-manifest.json');
  const manifestBytes = await readFile(manifestPath);
  const manifestDigest = createHash('sha256').update(manifestBytes).digest('hex');
  if (manifestDigest !== lock.artifactManifestSha256) {
    throw new Error(`Qualified kit manifest digest mismatch: ${manifestDigest}`);
  }
  const manifest = JSON.parse(manifestBytes);
  if (manifest.sourceRepository !== lock.sourceRepository) {
    throw new Error(`Candidate kit source repository mismatch: ${manifest.sourceRepository}`);
  }
  if (manifest.sourceCommit !== lock.sourceCommit) {
    throw new Error(`Candidate kit source commit mismatch: ${manifest.sourceCommit}`);
  }
  if (manifest.entry !== lock.entry || manifest.stability !== 'experimental') {
    throw new Error('Candidate kit public entry or stability does not match the lock.');
  }
  console.log(JSON.stringify({
    case: 'qualified core-kit trust pin',
    status: 'PASS',
    qualificationStatus: lock.qualificationStatus,
    qualificationHandback: lock.qualificationHandback,
    qualificationArtifactReview: artifactReview,
    kit,
    sourceCommit: manifest.sourceCommit,
    artifactManifestSha256: manifestDigest,
  }));

  const child = spawn(process.execPath, [path.join(root, 'tests', 'kit.mjs')], {
    cwd: root,
    env: {
      ...process.env,
      WORK_CLIENT_KIT: kit,
      WORK_CORE_COMMIT: lock.sourceCommit,
    },
    stdio: 'inherit',
  });
  const result = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => resolve({code, signal}));
  });
  if (result.code !== 0) {
    console.error(`Unchanged tests/kit.mjs exited ${result.signal ?? result.code}.`);
    process.exit(typeof result.code === 'number' ? result.code : 1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await verifyCoreKit();
}
