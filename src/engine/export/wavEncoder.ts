export function encodeAudioBufferToWavBlob(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, Math.max(1, buffer.numberOfChannels));
  const sampleRate = buffer.sampleRate || 44100;
  const length = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = length * blockAlign;
  const arrayBuf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuf);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch]![i] ?? 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuf], { type: 'audio/wav' });
}

export function createSilentWavBlob(durationSec = 1, sampleRate = 22050): Blob {
  const length = Math.max(1, Math.round(durationSec * sampleRate));
  const dataSize = length * 2;
  const arrayBuf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuf);
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);
  return new Blob([arrayBuf], { type: 'audio/wav' });
}

function writeAscii(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

export interface DecodedStereoAudio {
  sampleRate: number;
  channels: [Float32Array, Float32Array];
}

/** Parses an uncompressed 16-bit PCM WAV byte buffer, scanning RIFF chunks safely. */
export function parsePcmWavBytes(bytes: Uint8Array): DecodedStereoAudio | null {
  if (bytes.byteLength < 44) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (off: number) =>
    String.fromCharCode(
      bytes[off] ?? 0,
      bytes[off + 1] ?? 0,
      bytes[off + 2] ?? 0,
      bytes[off + 3] ?? 0
    );
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;

  let numChannels = 2;
  let sampleRate = 44100;
  let dataStart = -1;
  let dataLen = 0;

  let offset = 12;
  while (offset + 8 <= bytes.byteLength) {
    const chunkId = tag(offset);
    const chunkSize = view.getUint32(offset + 4, true);
    const bodyStart = offset + 8;
    if (chunkId === 'fmt ' && chunkSize >= 16 && bodyStart + 16 <= bytes.byteLength) {
      const audioFmt = view.getUint16(bodyStart, true);
      if (audioFmt !== 1) return null;
      numChannels = Math.max(1, view.getUint16(bodyStart + 2, true));
      sampleRate = Math.max(8000, view.getUint32(bodyStart + 4, true));
      const bitsPerSample = view.getUint16(bodyStart + 14, true);
      if (bitsPerSample !== 16) return null;
    } else if (chunkId === 'data') {
      dataStart = bodyStart;
      dataLen = Math.min(chunkSize, Math.max(0, bytes.byteLength - bodyStart));
      break;
    }
    // RIFF chunks are word-aligned (even byte padded)
    offset = bodyStart + chunkSize + (chunkSize & 1);
  }

  if (dataStart < 0 || dataLen < 2) return null;
  const frameBytes = numChannels * 2;
  const numFrames = Math.floor(dataLen / frameBytes);
  const left = new Float32Array(numFrames);
  const right = new Float32Array(numFrames);
  for (let i = 0; i < numFrames; i++) {
    const pos = dataStart + i * frameBytes;
    const l = view.getInt16(pos, true) / 32768;
    const r = numChannels > 1 ? view.getInt16(pos + 2, true) / 32768 : l;
    left[i] = l;
    right[i] = r;
  }
  return { sampleRate, channels: [left, right] };
}

export interface AudioMixSegment {
  channels: [Float32Array, Float32Array];
  sampleRate: number;
  startSec: number;
  durationSec: number;
  trimInSec: number;
  speed: number;
  volume: number;
  fadeInSec: number;
  fadeOutSec: number;
  sourceAlreadyTrimmed?: boolean;
}

/** Mixes stereo audio segments onto a timeline buffer and encodes as 44.1 kHz 16-bit PCM WAV. */
export function mixStereoTracksToWavBlob(
  segments: AudioMixSegment[],
  totalDurationSec: number,
  targetSampleRate = 44100
): Blob {
  const totalFrames = Math.max(1, Math.ceil(Math.max(0.1, totalDurationSec) * targetSampleRate));
  const outL = new Float32Array(totalFrames);
  const outR = new Float32Array(totalFrames);

  for (const seg of segments) {
    const srcL = seg.channels[0];
    const srcR = seg.channels[1];
    const srcLen = Math.min(srcL.length, srcR.length);
    if (srcLen === 0 || seg.durationSec <= 0 || seg.volume <= 0) continue;

    const rateRatio = seg.sampleRate / targetSampleRate;
    const speed = Math.max(0.25, Math.min(4, seg.speed || 1));
    const trimOffsetSamples = seg.sourceAlreadyTrimmed ? 0 : Math.max(0, seg.trimInSec) * seg.sampleRate;
    const startFrame = Math.max(0, Math.round(seg.startSec * targetSampleRate));
    const segFrames = Math.round(seg.durationSec * targetSampleRate);
    const endFrame = Math.min(totalFrames, startFrame + segFrames);
    const vol = Math.max(0, Math.min(2, seg.volume));

    for (let f = startFrame; f < endFrame; f++) {
      const localSec = (f - startFrame) / targetSampleRate;
      const srcPos = trimOffsetSamples + localSec * speed * rateRatio * targetSampleRate;
      const idx0 = Math.floor(srcPos);
      if (idx0 < 0 || idx0 >= srcLen) continue;
      const idx1 = Math.min(srcLen - 1, idx0 + 1);
      const frac = srcPos - idx0;

      let env = vol;
      if (seg.fadeInSec > 0 && localSec < seg.fadeInSec) {
        env *= Math.max(0, Math.min(1, localSec / seg.fadeInSec));
      }
      if (seg.fadeOutSec > 0 && seg.durationSec - localSec < seg.fadeOutSec) {
        env *= Math.max(0, Math.min(1, (seg.durationSec - localSec) / seg.fadeOutSec));
      }

      const lVal = (srcL[idx0]! * (1 - frac) + srcL[idx1]! * frac) * env;
      const rVal = (srcR[idx0]! * (1 - frac) + srcR[idx1]! * frac) * env;
      outL[f] = (outL[f] ?? 0) + lVal;
      outR[f] = (outR[f] ?? 0) + rVal;
    }
  }

  const dataSize = totalFrames * 4;
  const arrayBuf = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuf);
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, targetSampleRate, true);
  view.setUint32(28, targetSampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < totalFrames; i++) {
    const sl = Math.max(-1, Math.min(1, outL[i]!));
    const sr = Math.max(-1, Math.min(1, outR[i]!));
    view.setInt16(offset, sl < 0 ? sl * 0x8000 : sl * 0x7fff, true);
    view.setInt16(offset + 2, sr < 0 ? sr * 0x8000 : sr * 0x7fff, true);
    offset += 4;
  }
  return new Blob([arrayBuf], { type: 'audio/wav' });
}
