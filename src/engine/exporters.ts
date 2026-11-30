import type { EngravedScore, ScoreNote } from '../types/music';
import { getKeySignatureInfo, spellMidiForKey } from './musicTheory';
import { getTimeSignatureParts } from './quantizer';

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function vexDurationToXmlType(vexDur: string): string {
  switch (vexDur) {
    case 'w':
      return 'whole';
    case 'h':
      return 'half';
    case 'q':
      return 'quarter';
    case '8':
      return 'eighth';
    case '16':
      return '16th';
    default:
      return 'quarter';
  }
}

/**
 * Export an EngravedScore to valid MusicXML 4.0 (importable in MuseScore, Sibelius, Finale, Dorico).
 */
export function exportToMusicXml(score: EngravedScore): string {
  const keyInfo = getKeySignatureInfo(score.keySignature);
  const { beats, beatValue } = getTimeSignatureParts(score.timeSignature);
  const isGrand = score.resolvedClef === 'grand';
  const divisions = 4; // 4 divisions per quarter note = 16th note tick!

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">',
    '<score-partwise version="4.0">',
    '  <work>',
    `    <work-title>${escapeXml(score.title)}</work-title>`,
    '  </work>',
    '  <identification>',
    '    <encoding>',
    '      <software>ScoreCraft Web App</software>',
    `      <encoding-date>${new Date().toISOString().slice(0, 10)}</encoding-date>`,
    '    </encoding>',
    '  </identification>',
    '  <part-list>',
    '    <score-part id="P1">',
    '      <part-name>Piano</part-name>',
    '    </score-part>',
    '  </part-list>',
    '  <part id="P1">',
  ];

  const writeStaffNotes = (notes: ScoreNote[], staffNumber: number, voiceNumber: number) => {
    for (const n of notes) {
      if (n.isRest || n.pitches.length === 0) {
        lines.push('      <note>');
        lines.push('        <rest/>');
        lines.push(`        <duration>${n.durationTicks}</duration>`);
        lines.push(`        <voice>${voiceNumber}</voice>`);
        lines.push(`        <type>${vexDurationToXmlType(n.vexDuration)}</type>`);
        if (n.dots > 0) lines.push('        <dot/>');
        if (isGrand) lines.push(`        <staff>${staffNumber}</staff>`);
        lines.push('      </note>');
      } else {
        n.pitches.forEach((midi, idx) => {
          const sp = spellMidiForKey(midi, keyInfo);
          const alter = sp.accidental === '#' ? 1 : sp.accidental === 'b' ? -1 : 0;
          lines.push('      <note>');
          if (idx > 0) lines.push('        <chord/>');
          lines.push('        <pitch>');
          lines.push(`          <step>${sp.letter.toUpperCase()}</step>`);
          if (alter !== 0) lines.push(`          <alter>${alter}</alter>`);
          lines.push(`          <octave>${sp.octave}</octave>`);
          lines.push('        </pitch>');
          lines.push(`        <duration>${n.durationTicks}</duration>`);
          if (n.tieEnd) lines.push('        <tie type="stop"/>');
          if (n.tieStart) lines.push('        <tie type="start"/>');
          lines.push(`        <voice>${voiceNumber}</voice>`);
          lines.push(`        <type>${vexDurationToXmlType(n.vexDuration)}</type>`);
          if (n.dots > 0) lines.push('        <dot/>');
          if (isGrand) lines.push(`        <staff>${staffNumber}</staff>`);
          if (n.tieStart || n.tieEnd) {
            lines.push('        <notations>');
            if (n.tieEnd) lines.push('          <tied type="stop"/>');
            if (n.tieStart) lines.push('          <tied type="start"/>');
            lines.push('        </notations>');
          }
          lines.push('      </note>');
        });
      }
    }
  };

  score.measures.forEach((m, idx) => {
    lines.push(`    <measure number="${idx + 1}">`);
    if (idx === 0) {
      lines.push('      <attributes>');
      lines.push(`        <divisions>${divisions}</divisions>`);
      lines.push('        <key>');
      lines.push(`          <fifths>${keyInfo.fifths}</fifths>`);
      lines.push('        </key>');
      lines.push('        <time>');
      lines.push(`          <beats>${beats}</beats>`);
      lines.push(`          <beat-type>${beatValue}</beat-type>`);
      lines.push('        </time>');
      if (isGrand) {
        lines.push('        <staves>2</staves>');
        lines.push('        <clef number="1"><sign>G</sign><line>2</line></clef>');
        lines.push('        <clef number="2"><sign>F</sign><line>4</line></clef>');
      } else if (score.resolvedClef === 'bass') {
        lines.push('        <clef><sign>F</sign><line>4</line></clef>');
      } else {
        lines.push('        <clef><sign>G</sign><line>2</line></clef>');
      }
      lines.push('      </attributes>');
      lines.push('      <direction placement="above">');
      lines.push('        <direction-type>');
      lines.push('          <metronome>');
      lines.push('            <beat-unit>quarter</beat-unit>');
      lines.push(`            <per-minute>${score.bpm}</per-minute>`);
      lines.push('          </metronome>');
      lines.push('        </direction-type>');
      lines.push(`        <sound tempo="${score.bpm}"/>`);
      lines.push('      </direction>');
    }

    if (score.resolvedClef === 'bass') {
      writeStaffNotes(m.bassNotes, 1, 1);
    } else if (score.resolvedClef === 'treble') {
      writeStaffNotes(m.trebleNotes, 1, 1);
    } else {
      writeStaffNotes(m.trebleNotes, 1, 1);
      lines.push('      <backup>');
      lines.push(`        <duration>${score.ticksPerMeasure}</duration>`);
      lines.push('      </backup>');
      writeStaffNotes(m.bassNotes, 2, 2);
    }

    lines.push('    </measure>');
  });

  lines.push('  </part>');
  lines.push('</score-partwise>');
  return lines.join('\n');
}

function encodeVarLen(value: number): number[] {
  let v = Math.max(0, Math.floor(value));
  const out = [v & 0x7f];
  while ((v >>= 7) > 0) {
    out.unshift((v & 0x7f) | 0x80);
  }
  return out;
}

/**
 * Export an EngravedScore to a valid Standard MIDI File (SMF Type 0, .mid).
 */
export function exportToMidiBytes(score: EngravedScore): Uint8Array {
  const tpq = 480; // ticks per quarter note
  const usPerQuarter = Math.round(60_000_000 / score.bpm);

  interface RawEvt {
    tick: number;
    order: number;
    bytes: number[];
  }

  const rawEvents: RawEvt[] = [
    // Set Tempo meta event
    {
      tick: 0,
      order: 0,
      bytes: [
        0xff,
        0x51,
        0x03,
        (usPerQuarter >> 16) & 0xff,
        (usPerQuarter >> 8) & 0xff,
        usPerQuarter & 0xff,
      ],
    },
    // Program change: Acoustic Grand Piano (0)
    { tick: 0, order: 1, bytes: [0xc0, 0x00] },
  ];

  const secPerQuarter = 60 / score.bpm;
  for (const ev of score.events) {
    const startTick = Math.max(0, Math.round((ev.startSec / secPerQuarter) * tpq));
    const endTick = Math.max(
      startTick + 30,
      Math.round(((ev.startSec + ev.durationSec) / secPerQuarter) * tpq)
    );
    const vel = Math.max(30, Math.min(127, Math.round(ev.velocity * 110)));

    for (const midi of ev.pitches) {
      const m = Math.max(21, Math.min(108, Math.round(midi)));
      rawEvents.push({ tick: startTick, order: 3, bytes: [0x90, m, vel] });
      rawEvents.push({ tick: endTick, order: 2, bytes: [0x80, m, 0] });
    }
  }

  rawEvents.sort((a, b) => a.tick - b.tick || a.order - b.order);

  const trackBytes: number[] = [];
  let lastTick = 0;
  for (const re of rawEvents) {
    const delta = Math.max(0, re.tick - lastTick);
    lastTick = re.tick;
    trackBytes.push(...encodeVarLen(delta), ...re.bytes);
  }
  // End of track
  trackBytes.push(0x00, 0xff, 0x2f, 0x00);

  const trackLen = trackBytes.length;
  const header = [
    // MThd
    0x4d, 0x54, 0x68, 0x64,
    0x00, 0x00, 0x00, 0x06,
    0x00, 0x00, // Format 0
    0x00, 0x01, // 1 track
    (tpq >> 8) & 0xff, tpq & 0xff,
    // MTrk
    0x4d, 0x54, 0x72, 0x6b,
    (trackLen >> 24) & 0xff,
    (trackLen >> 16) & 0xff,
    (trackLen >> 8) & 0xff,
    trackLen & 0xff,
  ];

  return new Uint8Array([...header, ...trackBytes]);
}

export function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
