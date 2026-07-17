# Phase 0 — LLM constraint probes (OpenAI-compatible endpoint)
# Usage: .\scripts\phase0-probe.ps1 [-EnvFile .env.local]

param(
    [string]$EnvFile = (Join-Path (Join-Path $PSScriptRoot "..") ".env.local")
)

$ErrorActionPreference = "Stop"

function Load-EnvFile {
    param([string]$Path)
    if (-not (Test-Path $Path)) {
        throw "Env file not found: $Path"
    }
    Get-Content $Path | ForEach-Object {
        $line = $_.Trim()
        if ($line -eq "" -or $line.StartsWith("#")) { return }
        if ($line -match '^\s*([^#=]+)=(.*)$') {
            $name = $matches[1].Trim()
            $value = $matches[2].Trim()
            if ($value.StartsWith('"') -and $value.EndsWith('"')) {
                $value = $value.Substring(1, $value.Length - 2)
            }
            Set-Item -Path "env:$name" -Value $value
        }
    }
}

function Get-ChatCompletionsUrl {
    param([string]$BaseUrl)
    $base = $BaseUrl.TrimEnd('/')
    return @{
        Primary = "$base/chat/completions"
        Fallback = "$base/v1/chat/completions"
    }
}

function Parse-LlmResponseContent {
    param([string]$Raw)
    if (-not $Raw) { return $null }
    $trimmed = $Raw.Trim()
    if ($trimmed.StartsWith("{") -or $trimmed.StartsWith("[")) {
        return $trimmed | ConvertFrom-Json
    }
    # SSE: data: {...} lines
    $chunks = @()
    foreach ($line in ($Raw -split "`n")) {
        $line = $line.Trim()
        if ($line.StartsWith("data:")) {
            $payload = $line.Substring(5).Trim()
            if ($payload -and $payload -ne "[DONE]") {
                try { $chunks += ($payload | ConvertFrom-Json) } catch {}
            }
        }
    }
    if ($chunks.Count -eq 0) { throw "Could not parse response as JSON or SSE" }

    $content = ""
    $toolCalls = $null
    $finishReason = $null
    foreach ($chunk in $chunks) {
        $choice = $chunk.choices[0]
        if ($choice.delta.content) { $content += $choice.delta.content }
        if ($choice.message.content) { $content = $choice.message.content }
        if ($choice.message.tool_calls) { $toolCalls = $choice.message.tool_calls }
        if ($choice.delta.tool_calls) { $toolCalls = $choice.delta.tool_calls }
        if ($choice.finish_reason) { $finishReason = $choice.finish_reason }
    }
    return [PSCustomObject]@{
        choices = @(
            [PSCustomObject]@{
                finish_reason = $finishReason
                message = [PSCustomObject]@{
                    content = $content
                    tool_calls = $toolCalls
                }
            }
        )
    }
}

function Invoke-LlmProbe {
    param(
        [string]$Url,
        [string]$ApiKey,
        [hashtable]$Body
    )
    if (-not $Body.ContainsKey("stream")) {
        $Body.stream = $false
    }
    $json = $Body | ConvertTo-Json -Depth 20 -Compress
    try {
        $response = Invoke-WebRequest -Uri $Url -Method POST `
            -Headers @{
                "Authorization" = "Bearer $ApiKey"
                "Content-Type" = "application/json"
            } `
            -Body $json `
            -UseBasicParsing
        $parsed = Parse-LlmResponseContent -Raw $response.Content
        return @{
            Ok = $true
            StatusCode = $response.StatusCode
            Body = $parsed
            Raw = $response.Content
        }
    }
    catch {
        $status = $null
        $raw = $_.Exception.Message
        if ($_.Exception.Response) {
            $status = [int]$_.Exception.Response.StatusCode
            try {
                $reader = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
                $raw = $reader.ReadToEnd()
                $reader.Close()
            } catch {}
        }
        return @{
            Ok = $false
            StatusCode = $status
            Body = $null
            Raw = $raw
        }
    }
}

function Test-BasicCompletion {
    param([string]$Url, [string]$ApiKey, [string]$Model)
    $body = @{
        model = $Model
        temperature = 0
        messages = @(
            @{ role = "user"; content = "Reply with exactly: pong" }
        )
    }
    $res = Invoke-LlmProbe -Url $Url -ApiKey $ApiKey -Body $body
    if (-not $res.Ok) { return @{ Pass = $false; Detail = "HTTP $($res.StatusCode): $($res.Raw)" } }
    $content = $res.Body.choices[0].message.content
    if ($content -and $content.Trim().Length -gt 0) {
        return @{ Pass = $true; Detail = "content=$($content.Trim())" }
    }
    return @{ Pass = $false; Detail = "Empty choices[0].message.content" }
}

function Test-JsonObjectMode {
    param([string]$Url, [string]$ApiKey, [string]$Model)
    $body = @{
        model = $Model
        temperature = 0
        response_format = @{ type = "json_object" }
        messages = @(
            @{
                role = "system"
                content = "Respond ONLY with valid JSON matching the required shape. No markdown, no prose."
            }
            @{
                role = "user"
                content = 'Return JSON: {"ok":true}'
            }
        )
    }
    $res = Invoke-LlmProbe -Url $Url -ApiKey $ApiKey -Body $body
    if (-not $res.Ok) { return @{ Pass = $false; Detail = "HTTP $($res.StatusCode): $($res.Raw)" } }
    $rawContent = $res.Body.choices[0].message.content
    if (-not $rawContent) { $rawContent = "" }
    $content = $rawContent.Trim() -replace '```json|```', ''
    try {
        $parsed = $content | ConvertFrom-Json
        if ($parsed.ok -eq $true) {
            return @{ Pass = $true; Detail = "parsed ok=true" }
        }
        return @{ Pass = $false; Detail = "JSON valid but ok!=true: $content" }
    }
    catch {
        return @{ Pass = $false; Detail = "Invalid JSON in content: $content" }
    }
}

function Test-Tools {
    param([string]$Url, [string]$ApiKey, [string]$Model)
    $body = @{
        model = $Model
        temperature = 0
        tools = @(
            @{
                type = "function"
                function = @{
                    name = "get_time"
                    description = "Get the current time"
                    parameters = @{
                        type = "object"
                        properties = @{}
                    }
                }
            }
        )
        messages = @(
            @{ role = "user"; content = "What time is it? Use the get_time tool." }
        )
    }
    $res = Invoke-LlmProbe -Url $Url -ApiKey $ApiKey -Body $body
    if (-not $res.Ok) { return @{ Pass = $false; Detail = "HTTP $($res.StatusCode): $($res.Raw)" } }
    $toolCalls = $res.Body.choices[0].message.tool_calls
    if ($toolCalls -and $toolCalls.Count -gt 0) {
        $name = $toolCalls[0].function.name
        return @{ Pass = $true; Detail = "tool_calls[0].function.name=$name" }
    }
    return @{ Pass = $false; Detail = "No tool_calls in response; finish_reason=$($res.Body.choices[0].finish_reason)" }
}

function Test-Vision {
    param([string]$Url, [string]$ApiKey, [string]$Model)
    # 1x1 red PNG
    $pngB64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
    $body = @{
        model = $Model
        temperature = 0
        messages = @(
            @{
                role = "user"
                content = @(
                    @{ type = "text"; text = "What is the dominant color in this image? Reply in one word." }
                    @{
                        type = "image_url"
                        image_url = @{ url = "data:image/png;base64,$pngB64" }
                    }
                )
            }
        )
    }
    $res = Invoke-LlmProbe -Url $Url -ApiKey $ApiKey -Body $body
    if (-not $res.Ok) { return @{ Pass = $false; Detail = "HTTP $($res.StatusCode): $($res.Raw)" } }
    $content = $res.Body.choices[0].message.content
    if ($content -and $content.Trim().Length -gt 0) {
        return @{ Pass = $true; Detail = "content=$($content.Trim())" }
    }
    return @{ Pass = $false; Detail = "Empty response for vision request" }
}

# --- main ---
$envPath = (Resolve-Path $EnvFile -ErrorAction SilentlyContinue)
if (-not $envPath) { $envPath = $EnvFile }
Load-EnvFile -Path $envPath

$baseUrl = $env:LLM_BASE_URL
$apiKey = $env:LLM_API_KEY
$model = $env:LLM_MODEL

if (-not $baseUrl -or -not $apiKey -or -not $model) {
    Write-Error "Missing LLM_BASE_URL, LLM_API_KEY, or LLM_MODEL in $envPath"
    exit 1
}

$urls = Get-ChatCompletionsUrl -BaseUrl $baseUrl
$workingUrl = $null

# Resolve working endpoint URL
$ping = Invoke-LlmProbe -Url $urls.Primary -ApiKey $apiKey -Body @{
    model = $model
    messages = @(@{ role = "user"; content = "hi" })
}
if ($ping.Ok) {
    $workingUrl = $urls.Primary
}
else {
    $ping2 = Invoke-LlmProbe -Url $urls.Fallback -ApiKey $apiKey -Body @{
        model = $model
        messages = @(@{ role = "user"; content = "hi" })
    }
    if ($ping2.Ok) {
        $workingUrl = $urls.Fallback
    }
    else {
        Write-Error "Both endpoints failed. Primary: $($ping.Raw). Fallback: $($ping2.Raw)"
        exit 1
    }
}

Write-Host "Working endpoint: $workingUrl"
Write-Host "Model: $model"
Write-Host ""

$results = [ordered]@{
    endpoint = $workingUrl
    model = $model
    date = (Get-Date -Format "yyyy-MM-dd")
    basic = Test-BasicCompletion -Url $workingUrl -ApiKey $apiKey -Model $model
    json_object = Test-JsonObjectMode -Url $workingUrl -ApiKey $apiKey -Model $model
    tools = Test-Tools -Url $workingUrl -ApiKey $apiKey -Model $model
    vision = Test-Vision -Url $workingUrl -ApiKey $apiKey -Model $model
}

foreach ($key in @("basic", "json_object", "tools", "vision")) {
    $r = $results[$key]
    $status = if ($r.Pass) { "PASS" } else { "FAIL" }
    Write-Host "[$status] $key - $($r.Detail)"
}

$outFile = Join-Path $PSScriptRoot "phase0-results.json"
$results | ConvertTo-Json -Depth 5 | Set-Content -Path $outFile -Encoding UTF8
Write-Host ""
Write-Host "Results written to $outFile"

# Exit non-zero if basic fails (hard requirement)
if (-not $results.basic.Pass) { exit 1 }
