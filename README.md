# ScoreCraft — 음악을 악보로

오디오 파일(MP3, WAV, M4A, OGG, FLAC), MIDI 파일, 또는 실시간 마이크 녹음을 브라우저에서 분석해 오선 악보로 그려주는 웹 애플리케이션입니다.

## 주요 기능

- **브라우저 DSP 채보 엔진**: YIN 단선율 피치 검출, 4096샘플 Hann FFT 다성부 화음 검출, 스펙트럴 플럭스 온셋 검출, 자동 BPM 및 조표(Krumhansl-Schmuckler) 추정
- **VexFlow 오선 악보 렌더링**: 높은음자리표, 낮은음자리표, 피아노 대보표(Grand Staff), 자동 빔/임시표/붙임줄, 음이름(`C4`) 및 계이름(`도레미`) 라벨 표시
- **A/B 비교 재생**: 채보된 악보 피아노 합성음과 원본 오디오 비교 재생 및 실시간 음표 하이라이트
- **내보내기**: PDF 인쇄, SVG, MusicXML (`.musicxml`), MIDI (`.mid`)

## 실행 방법

```bash
npm install
npm run dev
```

## 프로덕션 빌드

```bash
npm run build
```
