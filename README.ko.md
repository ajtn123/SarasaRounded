<p align="center"><img src="assets/icon.svg" width="120" alt="Sarasa Rounded"></p>

# Sarasa Rounded

[English](README.md) · [简体中文](README.zh-CN.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [한국어](README.ko.md)

Sarasa Rounded는 [Sarasa Gothic](https://github.com/be5invis/Sarasa-Gothic)을 바탕으로 만든 둥근 고딕체입니다. 한국어, 중국어, 일본어와 라틴 문자를 함께 쓸 수 있습니다. 글자 굵기에 맞춰 획의 끝과 획이 만나는 부분을 둥글게 다듬었습니다.

## 글꼴 선택

| 패밀리 | 추천 용도 | 특징 |
| --- | --- | --- |
| Mono | 코드 편집기, 터미널 | 라틴 문자는 Iosevka를 기반으로 합니다. 반각 두 글자와 전각 한 글자의 폭이 같습니다. |
| Gothic | 본문, 제목 | 글자마다 폭이 다른 Inter의 라틴 문자와 전각 중심의 문장 부호를 조합했습니다. |
| UI | 메뉴, 표, 대시보드 | 라틴 문자는 Inter를 기반으로 합니다. 문장 부호는 모양에 따라 폭이 달라지고 숫자는 폭이 일정합니다. |

지역 코드는 기본으로 표시할 한자 모양을 결정합니다. 한국어에는 **K**를 권장합니다. 예를 들어 한국어를 사용하는 코드 편집기에는 `SarasaRoundedMonoK-Regular.otf`가 적합합니다.

- **K** 한국어, **J** 일본어, **SC** 중국어 간체, **TC** 대만 번체, **HC** 홍콩 번체는 동아시아 문자에 본고딕을 사용합니다.
- **CL**은 옛 한자 모양을 선호하는 사용자를 위한 버전입니다. 동아시아 문자에는 지역 접미사가 없는 Shanggu Sans를 사용합니다.

굵기는 ExtraLight, Light, Regular, SemiBold, Bold의 5단계이며 각 굵기마다 정체와 기울임꼴이 있습니다. 패밀리 3종과 지역별 버전 6종을 조합하면 총 180개 서체가 됩니다.

## 설치

**A 버전**은 힌팅을 적용하지 않고, **C 버전**은 문자 그룹별로 힌팅을 적용합니다. 두 버전의 글꼴 이름이 같으므로 같은 서체는 하나만 설치하세요. OTF와 OTC에 같은 서체가 들어 있는 경우에도 중복 설치를 피하세요.

| 형식 | 파일 하나에 포함된 서체 |
| --- | --- |
| OTF | 서체 1개 |
| OTC `family` | 패밀리와 지역이 같은 서체 10개 |
| OTC `style` | 굵기와 기울기가 같은 서체 18개 |
| `SarasaRounded.otc` | 전체 서체 180개 |

Windows에서 A 버전의 전체 OTC를 테스트한 결과 DirectWrite와 GDI의 파일 로딩은 성공했지만 GDI의 메모리 로딩은 실패했습니다. 앱에서 글꼴을 인식하지 못하면 개별 OTF나 작은 OTC를 사용해 보세요.

## 빌드

Node.js 26과 pnpm을 준비하세요. Linux에서는 `bsdtar`도 필요합니다. Ubuntu에서는 `libarchive-tools` 패키지에 포함되어 있습니다. 저장소 루트에서 다음 명령을 실행하면 한국어용 Mono Regular의 A 버전이 생성됩니다.

```sh
pnpm install --frozen-lockfile
pnpm build otf-a-K-Regular
```

필요한 원본 글꼴은 자동으로 내려받습니다. 빌드 결과는 `out/OTF-A/SarasaRoundedMonoK-Regular.otf`에 저장됩니다.

`pnpm release:plan`으로 빌드할 파일 수를 형식별로 확인할 수 있습니다. C 버전을 포함해 빌드하려면 [빌드 안내서(중국어)](BUILD.md)에 따라 Python과 AFDKO를 설정하세요. `pnpm release:fonts`를 실행하면 A 버전과 C 버전의 모든 서체를 빌드합니다.

## 감사의 말과 라이선스

[Sarasa Gothic](https://github.com/be5invis/Sarasa-Gothic), [Iosevka](https://github.com/be5invis/Iosevka), [Inter](https://github.com/rsms/inter), [본고딕](https://github.com/adobe-fonts/source-han-sans), [Shanggu](https://github.com/GuiWonder/Shanggu) 개발자 여러분께 감사드립니다.

[SIL Open Font License 1.1](LICENSE)을 따릅니다.
