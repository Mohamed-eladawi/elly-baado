# Uses the encoder that comes with Windows.
param([string]$Source,[string]$Folder,[string]$Name,[int]$Rate)
$ErrorActionPreference="Stop"
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]|Out-Null
[Windows.Media.Transcoding.MediaTranscoder,Windows.Media.Transcoding,ContentType=WindowsRuntime]|Out-Null
[Windows.Media.MediaProperties.MediaEncodingProfile,Windows.Media.MediaProperties,ContentType=WindowsRuntime]|Out-Null
$ms=[System.WindowsRuntimeSystemExtensions].GetMethods()|?{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1}
$op=$ms|?{$_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'}|select -First 1
$ap=$ms|?{$_.GetParameters()[0].ParameterType.Name -eq 'IAsyncActionWithProgress`1'}|select -First 1
function Wait-Op($o,$t){$k=$op.MakeGenericMethod($t).Invoke($null,@($o));$k.Wait();$k.Result}
$in=Wait-Op ([Windows.Storage.StorageFile]::GetFileFromPathAsync($Source)) ([Windows.Storage.StorageFile])
$fo=Wait-Op ([Windows.Storage.StorageFolder]::GetFolderFromPathAsync($Folder)) ([Windows.Storage.StorageFolder])
$out=Wait-Op ($fo.CreateFileAsync($Name,[Windows.Storage.CreationCollisionOption]::ReplaceExisting)) ([Windows.Storage.StorageFile])
$p=[Windows.Media.MediaProperties.MediaEncodingProfile]::CreateMp3([Windows.Media.MediaProperties.AudioEncodingQuality]::Low)
$p.Audio.ChannelCount=1;$p.Audio.SampleRate=$Rate;$p.Audio.Bitrate=$(if($Rate -gt 16000){48000}else{32000})
$r=Wait-Op ((New-Object Windows.Media.Transcoding.MediaTranscoder).PrepareFileTranscodeAsync($in,$out,$p)) ([Windows.Media.Transcoding.PrepareTranscodeResult])
if(-not $r.CanTranscode){throw "Cannot encode: $($r.FailureReason)"}
$k=$ap.MakeGenericMethod([double]).Invoke($null,@($r.TranscodeAsync()));$k.Wait()
