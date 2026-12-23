import assert from "node:assert/strict";
import { test } from "node:test";
import type { ToolParameter } from "../src/lib/wiro";
import {
  matchingRow,
  priceLine,
  priceRows,
  quote,
  shortStartingPrice,
  startingPrice,
  startingPriceText,
} from "../src/lib/price";

const perRun = {
  dynamicprice: [
    { inputs: { quality: "low", resolution: "1k" }, price: 0.006, priceMethod: "per-run" },
    { inputs: { quality: "high", resolution: "1k" }, price: 0.211, priceMethod: "per-run" },
  ],
};

test("the row for the chosen settings sets the price", () => {
  assert.equal(quote(perRun, { quality: "high", resolution: "1k" }).label, "$0.211");
  assert.equal(quote(perRun, { quality: "low", resolution: "1k" }).amount, 0.006);
  assert.equal(quote(perRun, { quality: "medium", resolution: "4k" }).label, "by run time");
});

test("price lists sent as JSON strings are read too", () => {
  assert.equal(priceRows({ dynamicprice: '[{"inputs":{},"price":0.035,"priceMethod":"per-output-file"}]' }).length, 1);
});

test("per-output-file, per-character, per-input-second and per-output-video-second prices", () => {
  const perOutput = { dynamicprice: [{ inputs: {}, price: 0.035, priceMethod: "per-output-file" }] };
  assert.equal(quote(perOutput, {}).label, "$0.035");
  assert.equal(quote(perOutput, { samples: 3 }).label, "$0.105 for 3 output files");
  assert.equal(quote(perOutput, {}).note, "$0.035 per output file.");

  const perCharacter = { dynamicprice: [{ inputs: {}, price: 0.00004, priceMethod: "per-input-character" }] };
  assert.equal(quote(perCharacter, {}).label, "$0.00004 / character");
  assert.equal(quote(perCharacter, {}, { promptChars: 500 }).label, "$0.02 for 500 characters");
  assert.equal(quote(perCharacter, {}).note, "$0.00004 per prompt character.");

  const perAudioSecond = { dynamicprice: [{ inputs: {}, price: 0.0003, priceMethod: "per-input-audio-second" }] };
  assert.equal(quote(perAudioSecond, {}).label, "$0.0003 / audio second");
  assert.equal(quote(perAudioSecond, {}).note, "$0.0003 per second of input audio.");

  const perVideoSecond = { dynamicprice: [{ inputs: {}, price: 0.1, priceMethod: "per-output-video-second" }] };
  assert.equal(quote(perVideoSecond, { duration: "5" }).label, "$0.50");
  assert.equal(quote(perVideoSecond, {}).note, "$0.10 per second of output video.");
});

test("a price per second of input video counts each input at most maxSeconds", () => {
  const vsr = {
    dynamicprice: [
      { inputs: { resolution: "720p" }, price: 0.015, priceMethod: "per-input-video-second", maxSeconds: 60 },
      { inputs: { resolution: "1080p" }, price: 0.025, priceMethod: "per-input-video-second", maxSeconds: 60 },
    ],
  };
  const unknown = quote(vsr, { resolution: "1080p" });
  assert.equal(unknown.label, "$0.025 / video second");
  assert.equal(unknown.note, "$0.025 per second of input video. Each input counts at most 60 seconds.");

  const short = quote(vsr, { resolution: "720p" }, { mediaSeconds: 20 });
  assert.equal(short.label, "about $0.30 for 20 seconds of input video");
  assert.equal(short.note, "$0.015 per second of input video.");

  const long = quote(vsr, { resolution: "720p" }, { mediaSeconds: 90 });
  assert.equal(long.label, "about $0.90 for 60 seconds of input video");
  assert.equal(
    long.note,
    "$0.015 per second of input video. Only the first 60 seconds of each input are processed and billed.",
  );

  // Without maxSeconds the whole input counts.
  const audio = { dynamicprice: [{ inputs: {}, price: 0.0003, priceMethod: "per-input-audio-second" }] };
  assert.equal(quote(audio, {}, { mediaSeconds: 100 }).label, "about $0.03 for 100 seconds of input audio");
});

test("every method shows its words, and an old id is billed by run time", () => {
  const one = (priceMethod: string) => ({ dynamicprice: [{ inputs: {}, price: 0.5, priceMethod }] });
  assert.equal(quote(one("per-run-second"), {}).label, "$0.50 / second");
  assert.equal(quote(one("per-total-token"), {}).label, "by tokens");
  assert.equal(quote(one("per-output-megapixel"), {}).label, "from $0.50");
  assert.equal(quote(one("reported-price"), {}).label, "about $0.50");
  assert.equal(quote(one("per-realtime-turn"), {}).label, "per conversation turn");
  for (const old of [
    "cpr",
    "cps",
    "cpo",
    "cpt",
    "cp-pixel",
    "cp-promptlength",
    "cp-audiosecondslength",
    "cp-outputVideoLength",
    "cp-realtimeturn",
    "cp-readoutput",
    "cp",
    "cp-request",
    "cp-image",
    "cp-frame",
    "cp-byte",
  ]) {
    assert.equal(quote(one(old), {}).label, "by run time", old);
  }
});

test("rows that count files bill the valid row with the highest count", () => {
  const rows = priceRows({
    dynamicprice: [
      { inputs: { inputImage: "QUANTITY:0" }, price: 0.03, priceMethod: "per-run" },
      { inputs: { inputImage: "QUANTITY:1" }, price: 0.05, priceMethod: "per-run" },
      { inputs: { inputImage: "QUANTITY:3" }, price: 0.09, priceMethod: "per-run" },
    ],
  });
  assert.equal(matchingRow(rows, {})?.price, 0.03);
  assert.equal(matchingRow(rows, { inputImage: ["a"] })?.price, 0.05);
  assert.equal(matchingRow(rows, { inputImage: ["a", "b"] })?.price, 0.05);
  assert.equal(matchingRow(rows, { inputImage: ["a", "b", "c"] })?.price, 0.09);
});

test("models without a price list are billed by run time", () => {
  assert.equal(quote({ approximatelycost: "0.0132" }, {}).label, "about $0.013");
  assert.equal(quote({ cps: "0.0005" }, {}).label, "$0.0005 / second");
  assert.equal(quote({}, {}).label, "by run time");
  assert.equal(quote({ dynamicprice: [{ inputs: {}, price: 0, priceMethod: "per-run" }] }, {}).label, "Free");
});

test("the caller's discount lowers the price and shows on the line", () => {
  const discounted = quote({ ...perRun, discount: 20 }, { quality: "high", resolution: "1k" });
  assert.equal(discounted.amount?.toFixed(4), "0.1688");
  assert.equal(priceLine(discounted), "$0.169 (20% off)");
  assert.equal(priceLine(quote(perRun, { quality: "low", resolution: "1k" })), "$0.006");
});

test("a run is free after a 100% discount, however the model is priced", () => {
  const reported = [{ inputs: {}, price: 0, priceMethod: "reported-price", note: "$0.14 per 1M tokens" }];
  for (const model of [{ dynamicprice: reported }, { approximatelycost: 0.0023 }, perRun]) {
    const free = quote({ ...model, discount: 100 }, { quality: "low", resolution: "1k" });
    assert.equal(free.amount, 0);
    assert.equal(priceLine(free), "Free (100% off)");
  }
});

test("starting prices take the discount off", () => {
  const offer = { ...perRun, discount: 60 };
  assert.equal(startingPrice(offer)?.amount.toFixed(6), "0.002400");
  assert.equal(startingPriceText(offer), "From $0.0024 per run (60% off)");
  assert.equal(shortStartingPrice(offer), "from $0.0024");
  assert.equal(startingPriceText({ approximatelycost: 0.0218, discount: "50" }), "About $0.011 per run (50% off)");
  assert.equal(startingPriceText({ approximatelycost: 0.0218, discount: 100 }), "Free (100% off)");
  assert.equal(shortStartingPrice({ ...perRun, discount: 100 }), "Free");
  assert.equal(shortStartingPrice(perRun), "from $0.006");
  assert.equal(shortStartingPrice({}), undefined);
});

test("starting prices for the search list", () => {
  assert.deepEqual(startingPrice(perRun), { amount: 0.006, method: "per-run" });
  assert.equal(startingPriceText(perRun), "From $0.006 per run");
  assert.equal(
    startingPriceText({ dynamicprice: [{ inputs: {}, price: 0.035, priceMethod: "per-output-file" }] }),
    "From $0.035 per output file",
  );
  assert.equal(startingPriceText({ approximatelycost: 0.0218 }), "About $0.022 per run");
  assert.equal(startingPriceText({}), undefined);
});

test("an output count setting multiplies a per-output price", () => {
  const perOutput = { dynamicprice: [{ inputs: {}, price: 0.035, priceMethod: "per-output-file" }] };
  assert.equal(quote(perOutput, { maxImages: 2 }).label, "$0.07 for 2 output files");
});

test("a per-output price counts the files a run makes", () => {
  const image = { id: "inputImage", type: "combinefileinput", label: "Image", required: true };
  const prompt = { id: "prompt", type: "textarea", label: "Prompt" };
  const perFile = (...items: ToolParameter[]) => ({
    dynamicprice: [{ inputs: {}, price: 0.059, priceMethod: "per-output-file" }],
    parameters: [{ items }],
  });
  const three = { inputImage: ["a.png", "b.png", "c.png"] };
  // One file for each size.
  const resize = perFile(image, prompt);
  const sizes = "1024x1024;1920x1080;1080x1920";
  assert.equal(quote(resize, { ...three, targetSizes: sizes }).label, "$0.177 for 3 output files");
  assert.equal(quote(resize, { targetSizes: "1200x628, 1080x1080," }).label, "$0.118 for 2 output files");
  assert.equal(quote(resize, { targetSizes: ["1200x628"] }).label, "$0.059");
  // One file for each input file on a model without a prompt.
  assert.equal(quote(perFile(image), three).label, "$0.177 for 3 output files");
  assert.equal(quote(perFile(image), {}).label, "$0.059");
  assert.equal(quote(perFile(image, prompt), three).label, "$0.059");
  // Kandinsky ImageSR 2.0 takes 8 images at 8K, and Wan 2.7 Image makes at most 4 separate images.
  const ten = { inputImage: Array.from({ length: 10 }, (_, index) => `${index}.png`) };
  assert.equal(quote(perFile(image), { ...ten, maxSize: "8K" }).label, "$0.472 for 8 output files");
  assert.equal(quote(perFile(image), { ...ten, maxSize: "4K" }).label, "$0.59 for 10 output files");
  const wan = perFile(image, prompt);
  assert.equal(quote(wan, { samples: 6, enableSequential: "false" }).label, "$0.236 for 4 output files");
  assert.equal(quote(wan, { samples: 6, enableSequential: "true" }).label, "$0.354 for 6 output files");
});

const imageFee = (price: number) => ({
  dynamicprice: [{ inputs: {}, price, priceMethod: "per-output-file", priceInput: 0.01 }],
});

test("each input image adds its price to every output file", () => {
  const sixteen = Array.from({ length: 16 }, (_, index) => `${index}.png`);
  const examples: [number, Record<string, unknown>, number][] = [
    [0.006, { samples: "1" }, 0.006],
    [0.006, { inputImage: ["a.png"], samples: "1" }, 0.016],
    [0.006, { inputImage: ["a.png", "b.png"], samples: 3 }, 0.078],
    [0.025, { inputImage: ["a.png"], inputImageMask: ["m.png"], inputImageMarkup: ["k.png"], samples: "2" }, 0.07],
    [0.025, { inputImage: ["a.png"], inputImageUrl: "https://x.test/1.png,https://x.test/2.png", samples: "1" }, 0.055],
    [0.025, { inputImage: ["", " ", "a.png"], samples: "1" }, 0.035],
    [0.025, { inputImage: "https://x.test/1.png", samples: "2" }, 0.07],
    [0.025, { inputImage: ["a.png", "a.png"], samples: "1" }, 0.045],
    [0.05, { inputImage: ["a.png"], n: "4" }, 0.24],
    [0.211, { inputImage: sixteen, samples: "10" }, 3.71],
    [0.006, { inputImage: ["boat, final.png"] }, 0.016],
  ];
  for (const [price, params, charge] of examples) {
    assert.equal(quote(imageFee(price), params).amount?.toFixed(6), charge.toFixed(6), JSON.stringify(params));
  }

  const plain = { dynamicprice: [{ inputs: {}, price: 0.03, priceMethod: "per-output-file" }] };
  assert.equal(priceLine(quote(plain, { inputImage: ["a.png", "b.png"], samples: "2" })), "$0.06 for 2 output files");
});

test("the price line says what the input images add", () => {
  const line = (params: Record<string, unknown>, discount?: number) =>
    priceLine(quote({ ...imageFee(0.006), discount }, params));
  assert.equal(line({}), "$0.006. Each input image adds $0.01 to every output file.");
  assert.equal(
    line({ inputImage: ["a.png"] }),
    "$0.016. This includes $0.01 for 1 input image, which adds $0.01 to every output file.",
  );
  const two = { inputImage: ["a.png", "b.png"], samples: 3 };
  assert.equal(
    line(two),
    "$0.078 for 3 output files. This includes $0.06 for 2 input images. Each adds $0.01 to every output file.",
  );
  assert.equal(
    line(two, 50),
    "$0.039 for 3 output files (50% off). This includes $0.03 for 2 input images. Each adds $0.005 to every output file.",
  );
});
