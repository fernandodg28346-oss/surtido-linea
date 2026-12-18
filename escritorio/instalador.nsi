; Instalador de Surtido de Línea para Windows (NSIS 3). Lo genera construir.js con:
;   makensis -DVERSION=x.y.z -DCARPETA=<dist\Surtido de Linea> -DSALIDA=<dist\Instalar...exe> -DICONO=<icono.ico> instalador.nsi
; · Se instala solo para el usuario (sin permisos de administrador) en %LOCALAPPDATA%\Programs\Surtido de Linea.
; · Ícono en el menú Inicio y, si se marca la casilla, en el escritorio.
; · Una versión nueva reemplaza a la anterior. Los datos (Documentos\Surtido de Linea y la configuración en
;   %APPDATA%\Surtido de Linea) no se tocan al actualizar ni al desinstalar.
; · Windows no deja que un programa se ancle solo en la barra de tareas: la última pantalla explica cómo hacerlo.
Unicode true
SetCompressor /SOLID lzma
!include "MUI2.nsh"

!define NOMBRE "Surtido de Linea"
!define EDITOR "controldeproduccion-devteam"
!define EXE "Surtido de Linea.exe"
!define CLAVE "Software\Microsoft\Windows\CurrentVersion\Uninstall\SurtidoDeLinea"

Name "Surtido de Línea ${VERSION}"
OutFile "${SALIDA}"
InstallDir "$LOCALAPPDATA\Programs\${NOMBRE}"
RequestExecutionLevel user
BrandingText "${EDITOR}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1034 "ProductName" "Surtido de Línea"
VIAddVersionKey /LANG=1034 "CompanyName" "${EDITOR}"
VIAddVersionKey /LANG=1034 "FileDescription" "Instalador de Surtido de Línea"
VIAddVersionKey /LANG=1034 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1034 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=1034 "LegalCopyright" "${EDITOR}"

!define MUI_ICON "${ICONO}"
!define MUI_UNICON "${ICONO}"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Instalar Surtido de Línea ${VERSION}"
!define MUI_WELCOMEPAGE_TEXT "Se va a instalar Surtido de Línea en este equipo, solo para tu usuario (no pide permisos de administrador).$\r$\n$\r$\nSi ya tienes una versión anterior, se actualiza y tus datos se conservan.$\r$\n$\r$\nSi el programa está abierto, se cerrará."
!define MUI_FINISHPAGE_TITLE "Surtido de Línea quedó instalado"
!define MUI_FINISHPAGE_TEXT "Está en el menú Inicio.$\r$\n$\r$\nPara tenerlo en la barra de tareas: ábrelo, haz clic derecho en su ícono de la barra y elige «Anclar a la barra de tareas»."
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Abrir Surtido de Línea"
; La casilla «mostrar léame» se usa para el ícono del escritorio.
!define MUI_FINISHPAGE_SHOWREADME ""
!define MUI_FINISHPAGE_SHOWREADME_TEXT "Crear ícono en el escritorio"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION IconoEscritorio

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Spanish"

; Cierra el programa si está abierto (solo los procesos de este usuario).
!macro CerrarPrograma
  nsExec::Exec 'taskkill /IM "${EXE}" /T'
  Sleep 1500
  nsExec::Exec 'taskkill /F /IM "${EXE}" /T'
  Sleep 500
!macroend

Section "Programa"
  !insertmacro CerrarPrograma
  ; Se quita la versión anterior completa (solo la carpeta del programa; los datos están en otra parte).
  ; Solo si ahí está el programa: así nunca se borra otra carpeta.
  IfFileExists "$INSTDIR\${EXE}" 0 +2
    RMDir /r "$INSTDIR"
  SetOutPath "$INSTDIR"
  File /r "${CARPETA}\*.*"
  WriteUninstaller "$INSTDIR\Desinstalar.exe"
  CreateShortCut "$SMPROGRAMS\Surtido de Línea.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0
  ; Si antes había ícono en el escritorio, se actualiza.
  IfFileExists "$DESKTOP\Surtido de Línea.lnk" 0 +2
    CreateShortCut "$DESKTOP\Surtido de Línea.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0
  ; «Agregar o quitar programas»
  WriteRegStr HKCU "${CLAVE}" "DisplayName" "Surtido de Línea"
  WriteRegStr HKCU "${CLAVE}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${CLAVE}" "Publisher" "${EDITOR}"
  WriteRegStr HKCU "${CLAVE}" "DisplayIcon" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "${CLAVE}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${CLAVE}" "UninstallString" '"$INSTDIR\Desinstalar.exe"'
  WriteRegDWORD HKCU "${CLAVE}" "NoModify" 1
  WriteRegDWORD HKCU "${CLAVE}" "NoRepair" 1
  WriteRegDWORD HKCU "${CLAVE}" "EstimatedSize" 280000
SectionEnd

Function IconoEscritorio
  CreateShortCut "$DESKTOP\Surtido de Línea.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0
FunctionEnd

Section "Uninstall"
  !insertmacro CerrarPrograma
  Delete "$SMPROGRAMS\Surtido de Línea.lnk"
  Delete "$DESKTOP\Surtido de Línea.lnk"
  DeleteRegKey HKCU "${CLAVE}"
  ; Solo la carpeta del programa. Documentos\Surtido de Linea (usuarios y entregas) y la configuración se quedan.
  IfFileExists "$INSTDIR\${EXE}" 0 +2
    RMDir /r "$INSTDIR"
  Delete "$INSTDIR\Desinstalar.exe"
  RMDir "$INSTDIR"
SectionEnd
