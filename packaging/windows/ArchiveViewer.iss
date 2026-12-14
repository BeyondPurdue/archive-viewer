; Archive Viewer, Windows installer (Inno Setup 6). Per-user install, no administrator rights needed.
; Build: iscc /DSrc=<staged folder> /DVersion=<x.y.z> /DOut=<output folder> ArchiveHistorian.iss
#ifndef Out
  #define Out "Output"
#endif
#ifndef Src
  #define Src "stage"
#endif
#ifndef Num
  #define Num "0.0.0"
#endif
#ifndef Version
  #define Version "0.0.0"
#endif
[Setup]
AppId={{A3C59E21-7B4D-4E6F-8C12-5D9E0F1A2B37}
AppName=Archive Viewer
AppVersion={#Version}
AppVerName=Archive Viewer {#Version}
VersionInfoVersion={#Num}
AppPublisher=Beyond Purdue by BM Global
AppPublisherURL=https://www.beyondpurdue.com/archive-viewer/
LicenseFile={#Src}\LICENSE
DefaultDirName={localappdata}\Programs\Archive Viewer
DefaultGroupName=Archive Viewer
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir={#Out}
OutputBaseFilename=Archive-Viewer-{#Version}-Windows-x64-Setup
SetupIconFile=icon.ico
UninstallDisplayIcon={app}\icon.ico
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"
[Files]
Source: "{#Src}\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion
Source: "icon.ico"; DestDir: "{app}"
[Dirs]
Name: "{userdocs}\Archive Viewer"
[Icons]
Name: "{group}\Archive Viewer"; Filename: "{app}\Archive Viewer.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\icon.ico"
Name: "{group}\Decode Archive"; Filename: "{app}\Decode Archive.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\icon.ico"
Name: "{group}\Archive Viewer data folder"; Filename: "{userdocs}\Archive Viewer"
Name: "{group}\Uninstall Archive Viewer"; Filename: "{uninstallexe}"
Name: "{autodesktop}\Archive Viewer"; Filename: "{app}\Archive Viewer.cmd"; WorkingDir: "{app}"; IconFilename: "{app}\icon.ico"; Tasks: desktopicon
[Run]
Filename: "{app}\Archive Viewer.cmd"; Description: "Start Archive Viewer now"; Flags: postinstall nowait skipifsilent shellexec
[Messages]
FinishedLabel=Archive Viewer is installed. Start "Decode Archive" to read your own archive disk. Your data is kept in Documents\Archive Viewer and stays there if you uninstall the program.
