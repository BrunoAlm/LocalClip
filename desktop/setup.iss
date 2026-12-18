; LocalClip-Setup.exe: installs the desktop app per user (no admin), adds shortcuts and an
; Add/Remove Programs entry, then runs install.ps1 to fetch LocalClip itself and check Claude Code.
#define Version GetEnv("LOCALCLIP_VERSION")

[Setup]
AppId={{A3D0F5DB-1D9C-4E88-A70B-3696E0D1674D}
AppName=LocalClip
AppVersion={#Version}
AppPublisher=LocalClip
AppCopyright=Copyright (C) 2026 LocalClip contributors, AGPL-3.0
VersionInfoVersion={#Version}
VersionInfoProductName=LocalClip
VersionInfoProductTextVersion={#Version}
VersionInfoDescription=LocalClip Setup
AppPublisherURL=https://github.com/BrunoAlm/LocalClip
DefaultDirName={localappdata}\Programs\LocalClip
DisableDirPage=yes
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
; Inno Setup 6.7+ turns on Windows' RedirectionGuard for itself, and up to 7.1.0 the apps it starts (Start LocalClip,
; the reopen after an update) inherit it: they can't follow the symlinks winget puts in WinGet\Links, so uv.exe and
; ffmpeg.exe fail with "No application is associated with the specified file".
RedirectionGuard=no
OutputDir=..
OutputBaseFilename=LocalClip-Setup
SetupIconFile=..\assets\localclip.ico
UninstallDisplayIcon={app}\LocalClip.exe
WizardStyle=modern
Compression=lzma2
SolidCompression=yes

[Files]
Source: "target\release\localclip.exe"; DestDir: "{app}"; DestName: "LocalClip.exe"; Flags: ignoreversion
Source: "..\install.ps1"; DestDir: "{tmp}"; Flags: deleteafterinstall

[Icons]
Name: "{autoprograms}\LocalClip"; Filename: "{app}\LocalClip.exe"
Name: "{autodesktop}\LocalClip"; Filename: "{app}\LocalClip.exe"
Name: "{autoprograms}\Close LocalClip"; Filename: "{localappdata}\LocalClip\Close LocalClip.cmd"; IconFilename: "{app}\LocalClip.exe"

[Run]
; Visible, because the first install may ask you to sign in to Claude Code. Skipped for the app's silent self-updates.
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -Command ""$env:LOCALCLIP_SETUP='1'; try {{ & '{tmp}\install.ps1' } catch {{ Write-Host $_ -ForegroundColor Red; pause }"""; StatusMsg: "Downloading LocalClip..."; Check: not WizardSilent
Filename: "{app}\LocalClip.exe"; Description: "Start LocalClip"; Flags: postinstall nowait skipifsilent
; The app's self-update runs this setup with /reopen=yes and closes; this starts it again.
Filename: "{app}\LocalClip.exe"; Parameters: "--updated"; Flags: nowait; Check: Reopen

[UninstallRun]
Filename: "powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{localappdata}\LocalClip\Close LocalClip.ps1"""; Flags: runhidden; RunOnceId: "StopLocalClip"

[Code]
function Reopen: Boolean;
begin
  Result := WizardSilent and (ExpandConstant('{param:reopen|no}') = 'yes');
end;
