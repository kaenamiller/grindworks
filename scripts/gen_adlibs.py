#!/usr/bin/env python3
"""Generate The Automator's between-song adlibs (Gemini TTS, Charon voice).

Writes takes to public/audio/vo/adlibs/takes/<id>_take<N>.wav (raw) and .m4a (trimmed, loudness-matched),
plus public/audio/vo/adlibs/takes/manifest.json for the preview sheet (adlibs-preview.html).
Each take is transcribed back and retried if the words don't match the script (catches read-aloud directions).

  python3 scripts/gen_adlibs.py            # all lines, 2 takes each
  python3 scripts/gen_adlibs.py adlib_pink_seam:3   # regenerate one take
"""
import base64, concurrent.futures as cf, json, os, re, subprocess, sys, urllib.error, urllib.request, wave

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public/audio/vo/adlibs/takes')
ENV = os.path.expanduser('~/Documents/diffui-nematron/.env')
KEY = re.search(r'GEMINI_API_KEY\s*=\s*["\']?([^\s"\']+)', open(ENV).read()).group(1)
TTS = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-tts:generateContent'
STT = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent'
VOICE = 'Charon'
TAKES = 2

BASE = 'underground pirate radio DJ on late-night FM, warm swagger, grin in the voice, '
# (id, kind, after-track or None, spoken text, delivery style)
LINES = [
    ('adlib_ore_factory', 'backsell', 'I Mine Ore at the Factory',
     "Mining ore at the factory? Honestly, same. Get back to that pink seam.", 'laid-back, amused, deadpan on "Same"'),
    ('adlib_one_more_try', 'backsell', 'One More Try',
     "Ate concrete? Good. Concrete's free. Go again.", 'tough-love coach, punchy short beats'),
    ('adlib_five_year_plan', 'backsell', "Your Five-Year Plan Can't",
     "The suits had a five-year plan for this harbor. Look how that went.", 'sly, mocking, chuckling at the end'),
    ('adlib_nobody_picked_us', 'backsell', 'Nobody Picked Us',
     "Nobody picked this dock, so we picked it ourselves.", 'proud underdog, rising warmth'),
    ('adlib_every_dead_end', 'backsell', 'Every Dead End',
     "Every dead end's just a wallride you haven't tried yet.", 'cool, knowing, a little philosophical'),
    ('adlib_somewhere_to_go', 'backsell', 'Somewhere to Go',
     "You've got somewhere to go now, skater. It's called the next line.", 'encouraging, upbeat'),
    ('adlib_clock_in', 'backsell', 'Clock In',
     "No timecards on this dock. Your shift starts when your wheels hit steel.", 'rebellious, confident'),
    ('adlib_combo_never_dies', 'backsell', 'Combo Never Dies',
     "They say the combo never dies. The Automator says... don't land sketchy.", 'hype first half, then dry comedic pause and warning'),
    ('adlib_feed_me_heat', 'backsell', 'Feed Me Heat',
     "That's basically the foundry's theme song. Feed it sparks, it pours you steel.", 'fired up, rhythmic'),
    ('adlib_ghost_on_the_line', 'backsell', 'Ghost on the Line',
     "If you hear wheels behind you, that's just your holo-ghost. Probably.", 'spooky late-night hush, playful on "Probably"'),
    ('adlib_my_own_bad_tricks', 'backsell', 'My Own Bad Tricks',
     "Bad tricks still make sparks. Sparks still make steel.", 'easygoing, reassuring'),
    ('adlib_no_permit_problem', 'backsell', 'No Permit Problem',
     "No permit? No problem. The building inspector called. I let it ring.", 'smug, deadpan'),
    ('adlib_pink_seam', 'backsell', 'Pink Seam',
     "You know where the pink seam is. Lay a rail over it and get paid.", 'smooth, conspiratorial'),
    ('adlib_harbor_haze', 'backsell', 'Harbor Haze',
     "Heat's coming off the smelters in waves. Take it slow, skater. The rail's not going anywhere.", 'slow, sun-drunk, lazy drawl, relaxed grin'),
    ('adlib_cut_it_up', 'backsell', 'Cut It Up',
     "You heard the record. The factory is open. Now go cut up some steel.", 'hype DJ energy, punchy, rhythmic like a scratch break'),
    ('adlib_neon_on_the_rail', 'backsell', 'Neon on the Rail',
     "Tomaranai. That means we don't stop. Grind it till the sunrise.", 'cool and smooth, say "Tomaranai" in clean Japanese, then a confident grin'),
    ('adlib_id_crane', 'station', None,
     "You're locked on GRIND FM, one-oh-eight-point-four, broadcasting off a crane nobody's allowed to climb.", 'classic station ID, booming and proud'),
    ('adlib_id_no_ads', 'station', None,
     "GRIND FM. No ads, no sponsors, no permits. Just steel and noise.", 'punchy station ID, each beat landing hard'),
    ('adlib_id_stay_tuned', 'station', None,
     "Stay tuned. More noise, less grid. GRIND FM, one-oh-eight-point-four.", 'smooth sign-off station ID'),
    ('adlib_id_ladder', 'station', None,
     "This is The Automator, top crane, Drydock Seven. The view's great. The ladder's terrible.", 'proud then dry comedic complaint'),
    ('adlib_grid_dead', 'station', None,
     "Grid's still dead, power's still out, and the machines are still running. Funny how that works.", 'sly, knowing'),
    ('adlib_saw_that', 'station', None,
     "Somebody out there just held a grind for forty meters. I saw that. The whole bay saw that.", 'impressed, building hype'),
    ('adlib_ore_pit_psa', 'station', None,
     "Public service announcement: the ore pit is not a swimming pool. Build a rail.", 'mock-official PSA voice, then blunt'),
    ('adlib_weather', 'station', None,
     "Weather report: hot by the Foundry, damp by the Cooling Pond, and sparks everywhere else.", 'parody weatherman, breezy'),
    ('adlib_traffic', 'station', None,
     "Traffic on the Overpass Deck: ghosts. Lots of ghosts. Mostly yours.", 'parody traffic report, amused'),
    ('adlib_ghost_crew', 'station', None,
     "Shout-out to the holo-ghost crew running loops while you sleep. Best workers this harbor ever had. Zero complaints.", 'warm shout-out, grinning'),
    ('adlib_suits', 'station', None,
     "If the suits are listening, and I know you are: the dock's ours now. Thanks for the steel.", 'defiant, taunting, low and close to the mic'),
    ('adlib_push_pop', 'station', None,
     "Long day? Short combo? Doesn't matter. Push, pop, repeat.", 'motivational, rhythmic chant at the end'),
    ('adlib_quarter_pipe', 'station', None,
     "Somewhere out there a quarter pipe is feeling lonely. Go pay it a visit.", 'mock-sentimental, playful'),
    ('adlib_you_did_that', 'station', None,
     "Crew's stamping bearings, the Ladle's pouring hot, and the bay's waking up. That's you. You did that.", 'building pride, heartfelt hype'),
    ('adlib_land_clean', 'station', None,
     "A kinetic press doesn't care how you land. I do, though. Land clean.", 'casual then firm'),
    ('adlib_requests', 'station', None,
     "Request line? Nope. A crane? Yep. Requests denied, vibes approved.", 'playful call-and-response, snappy'),
    ('adlib_economy', 'station', None,
     "Ore in, steel out, tricks in between. That's the whole economy, folks.", 'confident, wrapping it up with a grin'),
]


def post(url, body, timeout=90):
    req = urllib.request.Request(url, data=json.dumps(body).encode(),
                                 headers={'Content-Type': 'application/json', 'x-goog-api-key': KEY})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def words(s):
    s = s.lower().replace('one-oh-eight-point-four', '108.4').replace("'", '').replace('-', ' ')
    return re.findall(r"[a-z0-9]+", s)


def similarity(a, b):
    wa, wb = words(a), words(b)
    if not wa or not wb:
        return 0.0
    # word-level LCS ratio
    dp = [0] * (len(wb) + 1)
    for x in wa:
        prev = 0
        for j, y in enumerate(wb):
            cur = dp[j + 1]
            dp[j + 1] = prev + 1 if x == y else max(dp[j + 1], dp[j])
            prev = cur
    return 2 * dp[-1] / (len(wa) + len(wb))


def pcm_to_wav(path, pcm, rate=24000):
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate); w.writeframes(pcm)


def dur(path):
    return float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration',
                                          '-of', 'csv=p=0', path]).strip())


def gen(line, take):
    lid, kind, after, text, style = line
    stem = os.path.join(OUT, f'{lid}_take{take}')
    last = ''
    for attempt in range(4):
        try:
            r = post(TTS, {
                'contents': [{'role': 'user', 'parts': [{'text': text, 'speechMetadata': {'style': BASE + style}}]}],
                'generationConfig': {'responseModalities': ['AUDIO'],
                                     'speechConfig': {'voiceConfig': {'prebuiltVoiceConfig': {'voiceName': VOICE}}}},
            })
            d = r['candidates'][0]['content']['parts'][0]['inlineData']
            raw = base64.b64decode(d['data'])
            m = re.search(r'rate=(\d+)', d.get('mimeType', ''))
            if raw[:4] == b'RIFF':
                open(stem + '.wav', 'wb').write(raw)
            else:
                pcm_to_wav(stem + '.wav', raw, int(m.group(1)) if m else 24000)
            t = post(STT, {'contents': [{'parts': [
                {'inlineData': {'mimeType': 'audio/wav', 'data': base64.b64encode(open(stem + '.wav', 'rb').read()).decode()}},
                {'text': 'Transcribe verbatim every word spoken. Output only the transcript.'}]}]})
            heard = t['candidates'][0]['content']['parts'][0]['text'].strip()
            sim = similarity(text, heard)
            if sim < 0.82:
                last = f'mismatch {sim:.2f}: {heard[:120]}'
                continue
            # trim edge silence, match loudness to the broadcast clips, encode like them
            subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', stem + '.wav', '-af',
                            'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.05,'
                            'areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.15,areverse,'
                            'loudnorm=I=-16:TP=-1.5:LRA=11', '-ar', '24000', '-ac', '1',
                            '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', stem + '.m4a'], check=True)
            return dict(id=lid, take=take, ok=True, dur=round(dur(stem + '.m4a'), 2), sim=round(sim, 2), heard=heard, attempts=attempt + 1)
        except urllib.error.HTTPError as e:
            last = f'HTTP {e.code} {e.read()[:200]!r}'
        except Exception as e:
            last = repr(e)[:200]
    return dict(id=lid, take=take, ok=False, error=last)


def main():
    os.makedirs(OUT, exist_ok=True)
    mpath = os.path.join(OUT, 'manifest.json')
    prev = {}
    if os.path.exists(mpath):
        for r in json.load(open(mpath))['takes']:
            prev[(r['id'], r['take'])] = r
    jobs = [(l, t) for l in LINES for t in range(1, TAKES + 1)]
    if sys.argv[1:]:
        want = {tuple([a.split(':')[0], int(a.split(':')[1]) if ':' in a else None]) for a in sys.argv[1:]}
        jobs = [(l, t) for l in LINES for t in range(1, 6)
                if (l[0], t) in want or ((l[0], None) in want and t <= TAKES)]
    with cf.ThreadPoolExecutor(6) as ex:
        for res in ex.map(lambda a: gen(*a), jobs):
            prev[(res['id'], res['take'])] = res
            print(('OK  ' if res['ok'] else 'FAIL'), f"{res['id']}_take{res['take']}",
                  res.get('dur', ''), res.get('sim', ''), res.get('error', ''), flush=True)
    lines = [dict(id=l[0], kind=l[1], after=l[2], text=l[3], style=l[4]) for l in LINES]
    json.dump({'voice': VOICE, 'lines': lines, 'takes': sorted(prev.values(), key=lambda r: (r['id'], r['take']))},
              open(mpath, 'w'), indent=1)


if __name__ == '__main__':
    main()
