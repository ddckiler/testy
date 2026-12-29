; Тека програми — латиницею (C:\Program Files\Testy): llama-server і модулі ШІ на Windows
; надійно відкривають лише такі шляхи (назва програми кирилицею — лише в ярликах).
!macro preInit
  SetRegView 64
  WriteRegExpandStr HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation "$PROGRAMFILES64\Testy"
  WriteRegExpandStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "$PROGRAMFILES64\Testy"
  SetRegView 32
  WriteRegExpandStr HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation "$PROGRAMFILES64\Testy"
  WriteRegExpandStr HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation "$PROGRAMFILES64\Testy"
!macroend

; Правило брандмауера: учні з Wi-Fi класу мають достукатися до сервера учня (node.exe).
; Тека моделі ШІ — C:\ProgramData\Testy\models, без кирилиці в шляху, із записом для всіх користувачів.
!macro customInstall
  nsExec::Exec 'netsh advfirewall firewall delete rule name="Ухилес27"'
  nsExec::Exec 'netsh advfirewall firewall add rule name="Ухилес27" dir=in action=allow program="$INSTDIR\resources\node\node.exe" enable=yes profile=any'
  ; Ярлики з компасом: значок у самому Testy.exe — стандартний (його не переписуємо під Windows-збірку з Мака).
  CreateShortCut "$DESKTOP\Ухилес27.lnk" "$INSTDIR\Testy.exe" "" "$INSTDIR\resources\testy.ico" 0
  CreateShortCut "$SMPROGRAMS\Ухилес27.lnk" "$INSTDIR\Testy.exe" "" "$INSTDIR\resources\testy.ico" 0
  ReadEnvStr $0 ProgramData
  CreateDirectory "$0\Testy\models"
  nsExec::Exec 'icacls "$0\Testy" /grant *S-1-5-32-545:(OI)(CI)M /T /Q'
!macroend

!macro customUnInstall
  nsExec::Exec 'netsh advfirewall firewall delete rule name="Ухилес27"'
!macroend
