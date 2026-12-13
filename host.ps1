# SPDX-License-Identifier: AGPL-3.0-only
$ErrorActionPreference = 'Stop'
$script:ComposeFile = Join-Path $PSScriptRoot 'compose.yaml'

function Read-Options([string[]] $Arguments) {
    $value = @{
        Mode = ''; Image = $env:GLASS_IMAGE; Bind = $env:GLASS_BIND
        Port = $env:GLASS_PORT; Project = $env:COMPOSE_PROJECT_NAME
        Ssh = ''; SetupClient = $env:GLASS_SETUP_CLIENT
    }
    $modes = @('--detached', '--logs', '--stop', '--plan', '--check', '--help')
    $parameters = @{ '--image' = 'Image'; '--bind' = 'Bind'; '--port' = 'Port'; '--project' = 'Project'
                     '--ssh' = 'Ssh'; '--setup-from' = 'SetupClient' }
    for ($i = 0; $i -lt $Arguments.Length; $i++) {
        $argument = $Arguments[$i]
        if ($argument -in $modes) {
            if ($value.Mode) { throw 'Choose one hosting mode.' }
            $value.Mode = $argument
        } elseif ($parameters.ContainsKey($argument) -and $i + 1 -lt $Arguments.Length) {
            $value[$parameters[$argument]] = $Arguments[++$i]
        } else { throw "Unknown or incomplete option: $argument" }
    }
    if (!$value.Port) { $value.Port = '8080' }
    if (!$value.Project) { $value.Project = 'bambu-studio-glass' }
    return $value
}

function Is-PrivateIpv4([string] $Text) {
    $address = $null
    if (![Net.IPAddress]::TryParse($Text, [ref]$address) -or $address.ToString() -cne $Text -or
        $address.AddressFamily -ne [Net.Sockets.AddressFamily]::InterNetwork) { return $false }
    $octets = $address.GetAddressBytes()
    return $octets[0] -eq 10 -or ($octets[0] -eq 172 -and $octets[1] -ge 16 -and $octets[1] -le 31) -or
        ($octets[0] -eq 192 -and $octets[1] -eq 168)
}

function Select-Mode {
    if ([Console]::IsInputRedirected) { throw 'Specify --detached, --logs, --check, or --stop.' }
    [Console]::WriteLine('Bambu Studio Glass')
    [Console]::WriteLine('1  Start in the background')
    [Console]::WriteLine('2  Start and open the live log viewer')
    [Console]::WriteLine('3  Check the running service')
    [Console]::WriteLine('4  Stop the service and keep its data')
    [Console]::WriteLine('Q  Exit')
    while ($true) {
        switch ([Console]::ReadKey($true).KeyChar) {
            '1' { return '--detached' }
            '2' { return '--logs' }
            '3' { return '--check' }
            '4' { return '--stop' }
            'q' { return '--quit' }
        }
    }
}

function Find-LocalLanAddress([string] $Requested, [bool] $Interactive) {
    $addresses = @(Get-NetIPAddress -AddressFamily IPv4 -AddressState Preferred |
        Where-Object { (Is-PrivateIpv4 $_.IPAddress) -and !$_.SkipAsSource } |
        Sort-Object IPAddress -Unique)
    if ($Requested) {
        if (!(Is-PrivateIpv4 $Requested) -or $Requested -notin $addresses.IPAddress) {
            throw 'Select a private IPv4 address assigned to this host.'
        }
        return $Requested
    }
    if ($addresses.Count -eq 1) { return $addresses[0].IPAddress }
    if ($addresses.Count -eq 0) { throw 'No private LAN IPv4 address is assigned to this host.' }
    if (!$Interactive) { throw 'Multiple private IPv4 addresses are assigned. Select one with --bind or GLASS_BIND.' }
    [Console]::WriteLine('Choose the private LAN address for this instance.')
    for ($i = 0; $i -lt $addresses.Count; $i++) {
        [Console]::WriteLine(('{0}. {1} ({2})' -f ($i + 1), $addresses[$i].IPAddress, $addresses[$i].InterfaceAlias))
    }
    $choice = 0
    if (![int]::TryParse([Console]::ReadLine(), [ref]$choice) -or $choice -lt 1 -or $choice -gt $addresses.Count) {
        throw 'No valid private LAN address was selected.'
    }
    return $addresses[$choice - 1].IPAddress
}

function Resolve-Image([string] $Image, [bool] $Interactive) {
    if (!$Image -and (Get-Command git -ErrorAction SilentlyContinue)) {
        $revision = git -C $PSScriptRoot rev-parse HEAD 2>$null
        if ($LASTEXITCODE -eq 0 -and $revision -cmatch '^[a-f0-9]{40}$') {
            $Image = "ghcr.io/ding-ding-projects/bambu-studio-glass-desktop:sha-$revision"
        }
    }
    if (!$Image -and $Interactive) {
        [Console]::WriteLine('Enter the published image reference ending in a full source SHA tag or an immutable digest.')
        $Image = [Console]::ReadLine()
    }
    if ($Image -cnotmatch '^[a-z0-9][a-z0-9._:/-]+(?::sha-[a-f0-9]{40}|@sha256:[a-f0-9]{64})$') {
        throw 'Set GLASS_IMAGE or --image to a source SHA tag or immutable digest from the release.'
    }
    return $Image
}

function Compose([string[]] $Command) {
    $output = & docker @DockerTarget compose --project-name $script:Project --file $script:ComposeFile @Command
    if ($LASTEXITCODE -ne 0) { throw "Docker Compose command '$($Command[0])' failed with exit code $LASTEXITCODE." }
    return $output
}

function Load-HealthProbe {
    if ('GlassHosting.HealthProbe' -as [type]) { return }
    Add-Type -TypeDefinition @"
using System;
using System.IO;
using System.Net.Security;
using System.Net.Sockets;
using System.Security.Authentication;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
namespace GlassHosting {
    public static class HealthProbe {
        public static bool Check(string host, int port, string expected) {
            try {
                using (var tcp = new TcpClient()) {
                    var connect = tcp.ConnectAsync(host, port);
                    if (!connect.Wait(3500) || !tcp.Connected) return false;
                    tcp.ReceiveTimeout = 3500;
                    tcp.SendTimeout = 3500;
                    using (var tls = new SslStream(tcp.GetStream(), false, (sender, cert, chain, errors) => {
                        if (cert == null || (errors & SslPolicyErrors.RemoteCertificateNameMismatch) != 0) return false;
                        using (var sha = SHA256.Create()) {
                            var hash = BitConverter.ToString(sha.ComputeHash(cert.GetRawCertData())).Replace("-", "");
                            return String.Equals(expected, hash, StringComparison.OrdinalIgnoreCase);
                        }
                    })) {
                        tls.AuthenticateAsClient(host, null, SslProtocols.Tls12, false);
                        var request = Encoding.ASCII.GetBytes("GET /healthz HTTP/1.1\r\nHost: " + host + ":" + port + "\r\nConnection: close\r\n\r\n");
                        tls.Write(request, 0, request.Length);
                        using (var buffer = new MemoryStream()) {
                            var chunk = new byte[2048];
                            int count;
                            while ((count = tls.Read(chunk, 0, chunk.Length)) > 0) {
                                buffer.Write(chunk, 0, count);
                                if (buffer.Length > 8192) return false;
                            }
                            var result = Encoding.ASCII.GetString(buffer.ToArray());
                            return Regex.IsMatch(result, "^HTTP/1[.][01] 200 ")
                                && result.Contains("\"status\":\"ok\"");
                        }
                    }
                }
            } catch (Exception) { return false; }
        }
    }
}
"@
}

function Check-Health([string] $Bind, [int] $Port) {
    Load-HealthProbe
    $clock = [Diagnostics.Stopwatch]::StartNew()
    while ($clock.Elapsed.TotalSeconds -lt 75) {
        try {
            $fingerprint = (Compose @('exec', '-T', 'glass', '/usr/local/bin/glass-entrypoint', '--fingerprint') | Select-Object -Last 1)
            if ($fingerprint -cmatch '^[a-f0-9]{64}$' -and [GlassHosting.HealthProbe]::Check($Bind, $Port, $fingerprint)) {
                return $fingerprint
            }
        } catch { }
        Start-Sleep -Milliseconds 1500
    }
    throw 'The published HTTPS address did not pass its pinned health check. Run the log viewer for container status.'
}

function Show-Logs([string] $Url) {
    if ([Console]::IsInputRedirected) { throw 'Interactive log viewing needs a terminal. Use --detached for unattended hosting.' }
    $follow = $true
    $count = 35
    $refresh = $true
    $previous = ''
    while ($true) {
        if ($follow -or $refresh) {
            $status = Compose @('ps', 'glass') | Out-String
            $logs = Compose @('logs', '--no-color', '--tail', [string]$count, 'glass') | Out-String
            $content = "$status`n$logs"
            if ($refresh -or $previous -cne $content) {
                [Console]::Clear()
                [Console]::WriteLine("Bambu Studio Glass  $Url")
                [Console]::WriteLine("F follow/pause [$follow]   R refresh   Up/Down lines [$count]   Q leave (service stays running)")
                [Console]::WriteLine($content)
                $previous = $content
            }
            $refresh = $false
        }
        $wait = [Diagnostics.Stopwatch]::StartNew()
        while (!$([Console]::KeyAvailable) -and $wait.ElapsedMilliseconds -lt 2000) { Start-Sleep -Milliseconds 120 }
        if (![Console]::KeyAvailable) { continue }
        switch ([Console]::ReadKey($true).Key) {
            'Q' { return }
            'Escape' { return }
            'F' { $follow = !$follow; $refresh = $true; break }
            'R' { $refresh = $true; break }
            'UpArrow' { $count = [Math]::Min(500, $count + 15); $refresh = $true; break }
            'DownArrow' { $count = [Math]::Max(5, $count - 15); $refresh = $true; break }
        }
    }
}

try {
    $options = Read-Options $args
    $interactive = !$options.Mode
    if ($interactive) { $options.Mode = Select-Mode }
    if ($options.Mode -eq '--quit') { exit 0 }
    if ($options.Mode -eq '--help') {
        Write-Output 'host.bat [--detached | --logs | --check | --stop | --plan] [--ssh USER@PRIVATE_IP] [--bind PRIVATE_IP] [--setup-from CLIENT_IP] [--port PORT] [--project NAME] [--image SOURCE_TAG_OR_DIGEST]'
        exit 0
    }
    $portNumber = 0
    if ($options.Port -notmatch '^[0-9]{1,5}$' -or ![int]::TryParse($options.Port, [ref]$portNumber) -or $portNumber -lt 1024 -or $portNumber -gt 65535) { throw 'Choose a port from 1024 to 65535.' }
    if ($options.Project -cnotmatch '^[a-z0-9][a-z0-9_-]{0,62}$') { throw 'Choose a project name using lowercase letters, digits, hyphens or underscores.' }
    $script:Project = $options.Project
    $script:DockerTarget = @()
    if ($options.SetupClient -and !(Is-PrivateIpv4 $options.SetupClient)) { throw 'Choose a private IPv4 address for owner setup.' }
    $env:GLASS_SETUP_CLIENT = $options.SetupClient
    $env:GLASS_PORT = [string]$portNumber
    $env:GLASS_IMAGE = Resolve-Image $options.Image $interactive
    if ($options.Ssh) {
        if ($options.Ssh -cnotmatch '^([a-zA-Z_][a-zA-Z0-9_.-]{0,31})@([0-9.]+)$') { throw 'Use --ssh USER@PRIVATE_IP with an existing trusted SSH connection.' }
        $hostIp = $Matches[2]
        if (!(Is-PrivateIpv4 $hostIp) -or ($options.Bind -and $options.Bind -ne $hostIp)) { throw 'The SSH host and published address must match on the private network.' }
        $env:GLASS_BIND = $hostIp
        $script:DockerTarget = @('--host', "ssh://$($options.Ssh)")
        if ($options.Mode -ne '--plan') {
            $peer = & ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=6 $options.Ssh 'printenv SSH_CONNECTION'
            if ($LASTEXITCODE -ne 0 -or "$peer".Split(' ').Length -ne 4 -or "$peer".Split(' ')[2] -ne $hostIp) {
                throw 'The trusted SSH connection did not verify the selected host.'
            }
        }
    } elseif ($options.Mode -eq '--plan') {
        if (!(Is-PrivateIpv4 $options.Bind)) { throw 'A plan needs a private IPv4 address in --bind or GLASS_BIND.' }
        $env:GLASS_BIND = $options.Bind
    } else { $env:GLASS_BIND = Find-LocalLanAddress $options.Bind $interactive }
    if (!(Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Docker Desktop with Compose is required to host Glass.' }
    Compose @('version') | Out-Null
    if ($options.Mode -eq '--plan') { Compose @('config', '--format', 'json'); exit 0 }
    if ($options.Mode -eq '--stop') { Compose @('stop', 'glass'); exit 0 }
    $url = "https://$($env:GLASS_BIND):$portNumber/"
    if ($options.Mode -in @('--detached', '--logs')) {
        Compose @('pull', 'glass') | Out-Host
        $revision = & docker @DockerTarget image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' $env:GLASS_IMAGE
        if ($LASTEXITCODE -ne 0 -or $revision -cnotmatch '^[a-f0-9]{40}$') { throw 'The pulled image has no valid source revision label.' }
        if ($env:GLASS_IMAGE -cmatch ':sha-([a-f0-9]{40})$' -and $Matches[1] -cne $revision) { throw 'The image revision does not match its source SHA tag.' }
        if ($env:GLASS_SETUP_CLIENT) {
            $supportsSetup = & docker @DockerTarget image inspect --format '{{index .Config.Labels "org.dingdingprojects.glass.setup-client"}}' $env:GLASS_IMAGE
            if ($LASTEXITCODE -ne 0 -or $supportsSetup -ne '1') { throw 'This image does not support restricting the setup computer. Choose a newer release.' }
        }
        Compose @('up', '-d', '--no-build', '--pull', 'never', 'glass') | Out-Host
    }
    $verified = Check-Health $env:GLASS_BIND $portNumber
    Write-Output "Verified on this host: $url"
    Write-Output "TLS certificate SHA-256: $verified"
    if ($options.Mode -eq '--logs') { Show-Logs $url }
} catch {
    Write-Error $_.Exception.Message -ErrorAction Continue
    exit 1
}
