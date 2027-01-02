const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");

const context = { window: {} };
for (const file of ["data/demo-data.js", "data/p-idols.js", "data/support-cards.js", "data/ideal-decks.js"]) {
  vm.runInNewContext(fs.readFileSync(file, "utf8"), context, { filename: file });
}
const data = context.window.GAKUMAS_DATA;
assert.ok(Array.isArray(data.idols) && data.idols.length >= 1, "P-idol data must be an array");
assert.ok(Array.isArray(data.supportCards) && data.supportCards.length >= 1, "Support card data must be an array");
const unique = (items, field, label) => {
  const values = items.map(x => x[field]);
  assert.ok(values.every(Boolean), label + " must all have " + field);
  assert.equal(new Set(values).size, values.length, label + " IDs/names must be unique");
};
unique(data.idols, "id", "P-idols");
unique(data.supportCards, "id", "Support cards");
unique(data.supportCards, "name", "Support card names");
const cardIds = new Set(data.supportCards.map(x => x.id));
const idolIds = new Set(data.idols.map(x => x.id));
for (const deck of data.idealDecks?.decks || []) {
  assert.ok(idolIds.has(deck.idolId), "Ideal deck references unknown P-idol: " + deck.id);
  assert.equal(deck.cards.length, 6, "Ideal deck must contain six cards: " + deck.id);
  assert.ok(deck.cards.every(id => cardIds.has(id)), "Ideal deck references unknown support card: " + deck.id);
  assert.ok(data.idealDecks.sourceUrl && data.idealDecks.checkedAt, "Ideal deck database must include source and check date: " + deck.id);
}
for (const card of data.supportCards) {
  if (card.abilities?.length) {
    assert.ok(card.detailUrl && card.verifiedAt, "Verified support card must include detailUrl and verifiedAt: " + card.name);
  }
}
const readme = fs.readFileSync("README.md", "utf8");
const verifiedSupportCount = data.supportCards.filter(card => card.abilities?.length).length;
assert.ok(readme.includes("性能・アビリティ確認済み" + verifiedSupportCount + "枚"), "README verified support card count must match data");
assert.ok(readme.includes("性能確認" + verifiedSupportCount + "/220枚"), "README support card progress must match data");
for (const deck of data.idealDecks?.decks || []) {
  assert.ok(deck.sourceUrl, "Ideal deck must include a source URL: " + deck.id);
  if (deck.cardNames) {
    assert.equal(deck.cardNames.length, 6, "Ideal deck must include six card names: " + deck.id);
    deck.cards.forEach((id, index) => {
      const card = data.supportCards.find(item => item.id === id);
      assert.equal(card?.name, deck.cardNames[index], "Ideal deck card name must match catalog: " + deck.id);
    });
  }
}
const appSource = fs.readFileSync("app.js", "utf8");
const restoreStart = appSource.indexOf("function inspectBackupPayload(");
const restoreEnd = appSource.indexOf("\nfunction restoreBackup(", restoreStart);
assert.ok(restoreStart >= 0 && restoreEnd > restoreStart, "backup inspector must exist");
const inspectBackupPayload = vm.runInNewContext(appSource.slice(restoreStart, restoreEnd) + "\ninspectBackupPayload", {});
const validBackup = { format: "gakumas-assistant-backup", version: 1, exportedAt: "2027-01-02T00:00:00.000Z", state: {
  history: [{ id: "h1", favorite: true }], cards: [{ id: "c1", name: "カード", dupe: 2, level: 50, performanceByProgress: { "2-50": { sp: { Vo: 12, Da: 8, Vi: 4 }, support: 3 } } }],
  decks: [{}], trainingLog: [{}], skillInventory: [{ name: "スキル", count: 3, category: "センス", note: "memo" }], drinkInventory: [{ name: "ドリンク", count: 2 }]
}};
const inspected = inspectBackupPayload(validBackup);
assert.equal(inspected.counts.performanceEntries, 1);
assert.equal(inspected.counts.favorites, 1);
assert.equal(inspected.counts.skillCount, 3);
assert.equal(inspected.counts.drinkCount, 2);
assert.equal(inspected.state.cards[0].performanceByProgress["2-50"].sp.Vo, 12);
for (const mutate of [
  b => { b.state.cards[0].performanceByProgress["5-50"] = {}; },
  b => { b.state.cards[0].performanceByProgress["2-101"] = {}; },
  b => { b.state.cards[0].performanceByProgress["2-50"].sp.Vo = -1; },
  b => { b.state.cards[0].performanceByProgress["2-50"].support = "NaN"; },
  b => { b.state.skillInventory[0].count = 1000; },
  b => { b.state.drinkInventory[0].name = ""; },
  b => { b.state.cards[0].level = 101; }
]) {
  const bad = JSON.parse(JSON.stringify(validBackup)); mutate(bad);
  assert.throws(() => inspectBackupPayload(bad), /backup validation/, "invalid backup must be rejected");
}
const legacyBackup = inspectBackupPayload({ format: "gakumas-assistant-backup", version: 1, state: { history: [], cards: [], decks: [] } });
assert.equal(legacyBackup.counts.performanceEntries, 0, "legacy backups without optional inventories remain valid");


const commitStart=appSource.indexOf("function commitBackupRestore(");
const commitEnd=appSource.indexOf("\nfunction restoreBackup(",commitStart);
assert.ok(commitStart>=0&&commitEnd>commitStart,"backup restore commit helper must exist");
const commitBackupRestore=vm.runInNewContext(appSource.slice(commitStart,commitEnd)+ "\ncommitBackupRestore",{});
const liveState={plv:10,history:[{id:"old"}]};
const incoming={state:{plv:20,history:[{id:"new"}]}};
const failingStorage={setItem(){throw new Error("quota exceeded")}};
assert.throws(()=>commitBackupRestore(incoming,liveState,failingStorage,"key"),/quota exceeded/);
assert.equal(liveState.plv,10,"storage failure must not mutate current settings");
assert.equal(liveState.history[0].id,"old","storage failure must preserve current history");
let saved="";
const workingState={plv:10,history:[{id:"old"}]};
const workingStorage={setItem(key,value){assert.equal(key,"key");saved=value;}};
commitBackupRestore(incoming,workingState,workingStorage,"key");
assert.equal(workingState.plv,20,"successful restore applies settings");
assert.equal(workingState.history[0].id,"new","successful restore applies history");
assert.equal(JSON.parse(saved).plv,20,"successful restore persists before returning");


const csvHelpersStart=appSource.indexOf("function buildInventoryCsvRows(");
const csvHelpersEnd=appSource.indexOf("\nconst exportInventoryCsv=",csvHelpersStart);
assert.ok(csvHelpersStart>=0&&csvHelpersEnd>csvHelpersStart,"CSV export helpers must exist");
const csvContext={};
vm.runInNewContext(appSource.slice(csvHelpersStart,csvHelpersEnd),csvContext);
const csvState={cards:[{name:"=1+1",catalogId:"c1",owned:true,dupe:2,level:50,performanceByProgress:{"2-50":{sp:{Vo:12}}}}],skillInventory:[{name:'スキル,"特別"\n二行',count:3,category:"好調",note:"メモ,改行\nあり"}],drinkInventory:[{name:"@SUM(A1:A2)",count:2,note:"=cmd"}]};
const csvRows=csvContext.buildInventoryCsvRows(csvState,[{id:"c1",rarity:"SSR",type:"Vo",plan:"センス",acquisition:"恒常"}]);
assert.equal(csvRows.length,4,"CSV must contain header and all inventory entries");
assert.equal(csvRows[1][0],"サポートカード");
assert.equal(csvRows[1][7],2);
assert.equal(JSON.parse(csvRows[1][12])["2-50"].sp.Vo,12,"performance values must survive export row generation");
const csvText=csvContext.serializeInventoryCsv(csvRows);
assert.ok(csvText.startsWith("\uFEFF"),"CSV must include UTF-8 BOM");
assert.ok(csvText.includes('"\'=1+1"'),"formula-leading values must be neutralized");
assert.ok(csvText.includes('"\'@SUM(A1:A2)"'),"formula-leading @ values must be neutralized");
assert.ok(csvText.includes('"スキル,""特別""\n二行"'),"quotes and embedded newlines must be escaped");
assert.ok(csvText.includes('"メモ,改行\nあり"'),"commas and newlines must stay inside quoted cells");
assert.ok(csvText.includes('"\'=cmd"'),"formula-leading note must be neutralized");

const parserStart=appSource.indexOf("function parseInventoryCsv(");
const parserEnd=appSource.indexOf("\nconst showCsvPreview=",parserStart);
assert.ok(parserStart>=0&&parserEnd>parserStart,"CSV parser helper must exist");
const parseInventoryCsv=vm.runInNewContext(appSource.slice(parserStart,parserEnd)+"\nparseInventoryCsv",{});
const parsedCsv=parseInventoryCsv('\uFEFF分類,名前,メモ\r\n"スキルカード","カード,特別","引用 ""OK"" 改行\r\n2行目"\r\n\r\nPドリンク,お茶,');
assert.deepEqual(JSON.parse(JSON.stringify(parsedCsv)),[
  ["分類","名前","メモ"],
  ["スキルカード","カード,特別",'引用 "OK" 改行\r\n2行目'],
  ["Pドリンク","お茶",""]
],"CSV parser must handle BOM, CRLF, quoted commas, escaped quotes, multiline cells and blank rows");
assert.deepEqual(JSON.parse(JSON.stringify(parseInventoryCsv("a,b\n1,2\n"))),[["a","b"],["1","2"]],"trailing newline must not create an extra row");
assert.deepEqual(JSON.parse(JSON.stringify(parseInventoryCsv('a,"b""c"\n'))),[["a",'b"c']],"escaped quote at end of row must parse");
for(const malformed of ['a,"unterminated','a,"b"x','a"b,c','a,b\rc']) {
  assert.throws(()=>parseInventoryCsv(malformed),/CSVの引用符|CSVの改行形式/,"malformed CSV must be rejected: "+JSON.stringify(malformed));
}


new Function(appSource);
const helperStart = appSource.indexOf("function buildInventoryImportDraft(");
const helperEnd = appSource.indexOf("\nconst importInventoryCsv=", helperStart);
assert.ok(helperStart >= 0 && helperEnd > helperStart, "CSV draft builder must exist");
const buildInventoryImportDraft = vm.runInNewContext(appSource.slice(helperStart, helperEnd) + "\nbuildInventoryImportDraft", {});
const currentInventory = {
  cards: [{ id: "owned-1", catalogId: "card-1", name: "テストカード", dupe: 1, level: 20, owned: true, performanceByProgress: { "1-20": { sp: { Vo: 12 } } } }],
  skillInventory: [{ id: "skill-1", name: "スキル", category: "好調", count: 2, note: "既存メモ" }],
  drinkInventory: [],
};
const catalog = [{ id: "card-1", name: "テストカード" }];
const rows = [
  { kind: "サポートカード", name: " テストカード ", dupe: 2, level: 30, owned: true },
  { kind: "スキルカード", name: "スキル", category: "好調", count: 3, note: "更新メモ" },
  { kind: "Pドリンク", name: "お茶", count: 2, note: "" },
  { kind: "Pドリンク", name: " お茶 ", count: 1, note: "" },
];
const draft = buildInventoryImportDraft(rows, currentInventory, catalog, (() => { let id = 0; return () => "test-" + (++id); })());
assert.equal(draft.added, 1, "only one new unique drink should be added");
assert.equal(draft.updated, 3, "existing card, skill and repeated drink rows should update");
assert.equal(draft.cards[0].dupe, 2);
assert.deepEqual(JSON.parse(JSON.stringify(draft.cards[0].performanceByProgress)), { "1-20": { sp: { Vo: 12 } } }, "blank performance data must preserve existing metrics");
assert.equal(draft.skillInventory[0].count, 5);
assert.equal(draft.skillInventory[0].note, "更新メモ");
assert.equal(draft.drinkInventory[0].count, 3);
assert.equal(currentInventory.cards[0].dupe, 1, "draft building must not mutate live state");
assert.equal(currentInventory.skillInventory[0].count, 2, "draft building must not mutate live state");
assert.throws(() => buildInventoryImportDraft([{ kind: "不明", name: "bad" }], currentInventory, catalog), /不正/, "invalid input must fail before state mutation");
const capped = buildInventoryImportDraft([{ kind: "Pドリンク", name: "上限", count: 10 }], { cards: [], skillInventory: [], drinkInventory: [{ id: "cap", name: "上限", count: 995 }] }, [], () => "cap-new");
assert.equal(capped.drinkInventory[0].count, 999, "drink inventory count must remain capped at 999");

const previewStart=appSource.indexOf("const showCsvPreview=");
const previewEnd=appSource.indexOf("\nif(importInventoryCsv",previewStart);
assert.ok(previewStart>=0&&previewEnd>previewStart,"CSV preview mapper must exist");
const showCsvPreview=vm.runInNewContext(appSource.slice(previewStart,previewEnd)+"\nshowCsvPreview",{});
const roundTripState={cards:[{catalogId:"round-card",name:"テストサポカ",owned:false,dupe:3,level:80,performanceByProgress:{"3-80":{sp:{Da:15},support:4}}}],skillInventory:[{name:'スキル,"特別"\n二行',count:7,category:"好調",note:'メモ,"詳細"\n二行目'}],drinkInventory:[{name:"元気ドリンク",count:4,note:"持ち込み用"}]};
const roundTripCatalog=[{id:"round-card",rarity:"SSR",type:"Da",plan:"センス",acquisition:"恒常"}];
const roundTripRows=csvContext.buildInventoryCsvRows(roundTripState,roundTripCatalog);
const roundTripText=csvContext.serializeInventoryCsv(roundTripRows);
const roundTripParsed=showCsvPreview(parseInventoryCsv(roundTripText));
const roundTripDraft=buildInventoryImportDraft(roundTripParsed,{cards:[],skillInventory:[],drinkInventory:[]},roundTripCatalog,(()=>{let n=0;return()=>"round-"+(++n)})());
assert.equal(roundTripDraft.added,3,"CSV export/import round-trip must restore all inventory types");
assert.equal(roundTripDraft.cards[0].owned,false,"support-card ownership must survive round-trip");
assert.equal(roundTripDraft.cards[0].dupe,3);
assert.equal(roundTripDraft.cards[0].level,80);
assert.deepEqual(JSON.parse(JSON.stringify(roundTripDraft.cards[0].performanceByProgress)),{"3-80":{sp:{Da:15},support:4}},"support-card performance data must survive round-trip");
assert.equal(roundTripDraft.skillInventory[0].name,'スキル,"特別"\n二行',"skill-card names with quotes and newlines must survive round-trip");
assert.equal(roundTripDraft.skillInventory[0].category,"好調");
assert.equal(roundTripDraft.skillInventory[0].note,'メモ,"詳細"\n二行目',"notes with quotes and newlines must survive round-trip");
assert.equal(roundTripDraft.skillInventory[0].count,7);
assert.equal(roundTripDraft.drinkInventory[0].name,"元気ドリンク");
assert.equal(roundTripDraft.drinkInventory[0].count,4);

const historyHelperStart=appSource.indexOf("function buildHistoryCsvRows(");
const historyHelperEnd=appSource.indexOf("function history()",historyHelperStart);
assert.ok(historyHelperStart>=0&&historyHelperEnd>historyHelperStart,"history CSV row builder must exist");
const buildHistoryCsvRows=vm.runInNewContext(appSource.slice(historyHelperStart,historyHelperEnd)+"\nbuildHistoryCsvRows",{});
const historyRows=buildHistoryCsvRows([{id:"h-1",date:"2027-01-02",idol:"=HYPERLINK(1)",pIdol:"カード,特別",scenario:"N.I.A",vo:1200,da:1300,vi:1400,score:25000,rank:"SSS",favorite:true,memo:'メモ,"引用"\\n2行目'},{id:"h-2",idol:"花海咲季",favorite:false}]);
assert.equal(historyRows.length,3,"history export must include every visible record");
assert.deepEqual(JSON.parse(JSON.stringify(historyRows[0])),["記録ID","日付","アイドル名","Pアイドル名・衣装","シナリオ","Vo","Da","Vi","最終スコア","評価ランク","お気に入り","メモ"]);
assert.equal(historyRows[1][2],"=HYPERLINK(1)","history values are passed intact to shared safe CSV serializer");
assert.equal(historyRows[1][10],"はい");
assert.equal(historyRows[1][11],'メモ,"引用"\\n2行目');
assert.equal(historyRows[2][2],"花海咲季");

const html = fs.readFileSync("index.html", "utf8");
const appIndex = html.indexOf('src="./app.js"');
assert.ok(appIndex > -1, "app.js must be loaded");
for (const file of ["data/p-idols.js", "data/support-cards.js", "data/ideal-decks.js"]) {
  const index = html.indexOf('src="./' + file + '"');
  assert.ok(index > -1 && index < appIndex, file + " must load before app.js");
  assert.ok(fs.readFileSync("sw.js", "utf8").includes("./" + file), file + " must be precached");
}
console.log("Validation passed:", data.idols.length, "P-idols,", data.supportCards.length, "support cards,", (data.idealDecks?.decks || []).length, "ideal decks.");

const historyImportStart=appSource.indexOf("function buildHistoryCsvImportDraft(");
const historyImportEnd=appSource.indexOf("\nfunction commitHistoryCsvImport(",historyImportStart);
assert.ok(historyImportStart>=0&&historyImportEnd>historyImportStart,"history CSV import draft helper must exist");
const buildHistoryCsvImportDraft=vm.runInNewContext(appSource.slice(historyImportStart,historyImportEnd)+"\nbuildHistoryCsvImportDraft",{});
const importedHistory=buildHistoryCsvImportDraft([
["記録ID","日付","アイドル名","Pアイドル名・衣装","シナリオ","Vo","Da","Vi","最終スコア","評価ランク","お気に入り","メモ"],
["h-existing","2027-01-02","花海咲季","衣装A","N.I.A","100","200","300","25000","SSS","はい",'引用,"あり"\n二行目'],
["","2027-01-01","月村手毬","","初","0","0","0","1000","A","いいえ","新規"]
], [{id:"h-existing",createdAt:123,score:1,memo:"old"}], (()=>{let n=0;return()=>"new-"+(++n)})());
assert.equal(importedHistory.added,1);
assert.equal(importedHistory.updated,1);
assert.equal(importedHistory.history[0].createdAt,123,"updating an existing ID preserves its original creation timestamp");
assert.equal(importedHistory.history[0].score,25000);
assert.equal(importedHistory.history[0].memo,'引用,"あり"\n二行目');
assert.equal(importedHistory.history[1].id,"new-1");
assert.equal(importedHistory.history[1].rankScore,6);
assert.throws(()=>buildHistoryCsvImportDraft([["記録ID","日付","アイドル名","Pアイドル名・衣装","シナリオ","Vo","Da","Vi","最終スコア","評価ランク","お気に入り","メモ"],["x","2027-02-30","咲季","","初","0","0","0","0","","いいえ",""]],[]),/日付が不正/);
assert.throws(()=>buildHistoryCsvImportDraft([["記録ID","日付","アイドル名","Pアイドル名・衣装","シナリオ","Vo","Da","Vi","最終スコア","評価ランク","お気に入り","メモ"],["x","2027-01-01","咲季","","初","-1","0","0","0","","いいえ",""]],[]),/Voは0以上/);
assert.throws(()=>buildHistoryCsvImportDraft([["記録ID","日付","アイドル名","Pアイドル名・衣装","シナリオ","Vo","Da","Vi","最終スコア","評価ランク","お気に入り","メモ"],["x","2027-01-01","咲季","","初","0","0","0","0","","いいえ",""],["x","2027-01-02","手毬","","初","0","0","0","0","","いいえ",""]],[]),/記録IDが重複/);
const commitHistoryStart=appSource.indexOf("function commitHistoryCsvImport(");
const commitHistoryEnd=appSource.indexOf("\nfunction history()",commitHistoryStart);
assert.ok(commitHistoryStart>=0&&commitHistoryEnd>commitHistoryStart,"history CSV commit helper must exist");
const commitHistoryCsvImport=vm.runInNewContext(appSource.slice(commitHistoryStart,commitHistoryEnd)+"\ncommitHistoryCsvImport",{});
const importLive={history:[{id:"old"}],plv:10};let importSaved="";
const importStorage={setItem(k,v){importSaved=v}};
const importDraft={history:[{id:"new"}],added:1,updated:0};
commitHistoryCsvImport(importDraft,importLive,importStorage,"key");
assert.equal(importLive.history[0].id,"new");
assert.equal(JSON.parse(importSaved).plv,10);
const importFailureState={history:[{id:"safe"}],plv:10};
assert.throws(()=>commitHistoryCsvImport(importDraft,importFailureState,{setItem(){throw Error("quota")}},"key"),/quota/);
assert.equal(importFailureState.history[0].id,"safe","storage failure must not mutate history");

const historyFilterStart=appSource.indexOf("function filterHistoryRecords(");
const historyFilterEnd=appSource.indexOf("\nfunction history()",historyFilterStart);
assert.ok(historyFilterStart>=0&&historyFilterEnd>historyFilterStart,"history search helper must exist");
const filterHistoryRecords=vm.runInNewContext(appSource.slice(historyFilterStart,historyFilterEnd)+"\nfilterHistoryRecords",{});
const searchableHistory=[
{id:"a1",date:"2027-01-02",idol:"花海咲季",pIdol:"桜フォト",scenario:"N.I.A",rank:"SSS",memo:"初めての成功"},
{id:"a2",date:"2026-12-20",idol:"月村手毬",pIdol:"白線",scenario:"初",rank:"A",memo:"Vo特化"},
{id:"a3",date:"2026-12-01",idol:"花海咲季",pIdol:"別衣装",scenario:"初",rank:"S",memo:"お気に入り"}
];
assert.equal(filterHistoryRecords(searchableHistory,"咲季").length,2);
assert.equal(filterHistoryRecords(searchableHistory,"咲季 SSS").length,1,"multiple search terms must all match");
assert.equal(filterHistoryRecords(searchableHistory,"Vo").length,1);
assert.equal(filterHistoryRecords(searchableHistory,"白線").length,1);
assert.equal(filterHistoryRecords(searchableHistory,"").length,3);
assert.equal(filterHistoryRecords(searchableHistory,"not found").length,0);

assert.ok(appSource.includes("const all=rows,avg=all.length"),"history analytics must use the same filtered records as the visible history list");
assert.ok(appSource.includes("絞り込み結果の統計"),"history analytics heading must describe filtered scope");
const historyDateStart=appSource.indexOf("function filterHistoryDateRange(");
const historyDateEnd=appSource.indexOf("\nfunction filterHistoryRecords(",historyDateStart);
assert.ok(historyDateStart>=0&&historyDateEnd>historyDateStart,"history date-range helper must exist");
const filterHistoryDateRange=vm.runInNewContext(appSource.slice(historyDateStart,historyDateEnd)+"\nfilterHistoryDateRange",{});
const datedHistory=[{id:"old",date:"2026-12-31"},{id:"today",date:"2027-01-02"},{id:"future",date:"2027-01-03"},{id:"missing"}];
assert.deepEqual(JSON.parse(JSON.stringify(filterHistoryDateRange(datedHistory,"2027-01-02","2027-01-02"))),[datedHistory[1]],"date range includes both boundary dates");
assert.deepEqual(JSON.parse(JSON.stringify(filterHistoryDateRange(datedHistory,"2027-01-02",""))),[datedHistory[1],datedHistory[2]],"start-only filter");
assert.deepEqual(JSON.parse(JSON.stringify(filterHistoryDateRange(datedHistory,"","2026-12-31"))),[datedHistory[0]],"end-only filter");
assert.deepEqual(JSON.parse(JSON.stringify(filterHistoryDateRange(datedHistory,"2027-01-04","2027-01-01"))),[],"reversed range safely returns no records");
assert.equal(filterHistoryDateRange(datedHistory,"","").length,4,"empty range preserves all entries");
assert.ok(appSource.includes('id="historyStartDate"')&&appSource.includes('id="historyEndDate"'),"history view exposes date controls");
assert.ok(appSource.includes("buildHistoryCsvRows(rows)"),"CSV export uses filtered rows");
