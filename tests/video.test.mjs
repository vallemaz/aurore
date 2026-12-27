import { test } from "node:test";
import assert from "node:assert/strict";
import { lecteurVideo } from "../site/video.js";

const src = (url) => lecteurVideo(url)?.src ?? null;

test("YouTube : toutes les formes d'adresse", () => {
  const attendu = "https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?playsinline=1&autoplay=1&rel=0";
  assert.equal(src("https://www.youtube.com/watch?v=aqz-KE-bpKQ"), attendu);
  assert.equal(src("https://youtu.be/aqz-KE-bpKQ"), attendu);
  assert.equal(src("https://m.youtube.com/watch?v=aqz-KE-bpKQ&t=30"), attendu);
  assert.equal(lecteurVideo("https://www.youtube.com/shorts/aqz-KE-bpKQ").vertical, true);
});

test("autres sites connus", () => {
  assert.equal(src("https://www.dailymotion.com/video/x8abcd1"), "https://www.dailymotion.com/embed/video/x8abcd1?autoplay=1");
  assert.equal(src("https://vimeo.com/123456789"), "https://player.vimeo.com/video/123456789?autoplay=1&playsinline=1");
  assert.equal(src("https://x.com/PSG_inside/status/1234567890123456789"), "https://platform.twitter.com/embed/Tweet.html?id=1234567890123456789&dnt=true");
  assert.equal(src("https://twitter.com/PSG_inside/status/1234567890123456789"), "https://platform.twitter.com/embed/Tweet.html?id=1234567890123456789&dnt=true");
  assert.equal(src("https://www.instagram.com/reel/C1a2b3c4d5/"), "https://www.instagram.com/reel/C1a2b3c4d5/embed/");
  assert.equal(src("https://www.tiktok.com/@ligue1/video/7312345678901234567"), "https://www.tiktok.com/embed/v2/7312345678901234567");
});

test("site inconnu : pas d'intégration, juste un lien", () => {
  assert.equal(lecteurVideo("https://www.francetvinfo.fr/video/123"), null);
  assert.equal(lecteurVideo("https://example.net/video-sauvetage"), null);
});

test("adresses piégées refusées", () => {
  assert.equal(lecteurVideo("javascript:alert(1)"), null);
  assert.equal(lecteurVideo("http://www.youtube.com/watch?v=aqz-KE-bpKQ"), null);
  assert.equal(lecteurVideo("https://youtube.com.evil.example/watch?v=aqz-KE-bpKQ"), null);
  assert.equal(lecteurVideo("https://www.youtube.com/watch?v=<script>"), null);
  assert.equal(lecteurVideo("pas une adresse"), null);
});
