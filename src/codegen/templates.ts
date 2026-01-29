import type { ApiEndpoint, CodeLanguage } from '../types.js';

const BASE_URL = 'https://api.gameball.co';

/// <summary> Generates a code example for an API endpoint in the specified language </summary>
export function generateCode(ep: ApiEndpoint, lang: CodeLanguage, body?: string): string {
  const url = `${BASE_URL}${ep.path}`;
  const hasBody = ep.method !== 'GET' && body;

  switch (lang) {
    case 'curl':
      return [
        `curl -X ${ep.method} "${url}"`,
        `  -H "APIKey: {{your-api-key}}"`,
        `  -H "SecretKey: {{your-secret-key}}"`,
        hasBody ? `  -H "Content-Type: application/json"` : null,
        hasBody ? `  -d '${body}'` : null,
      ].filter(Boolean).join(' \\\n');

    case 'javascript':
      return [
        `const response = await fetch("${url}", {`,
        `  method: "${ep.method}",`,
        `  headers: {`,
        `    "APIKey": "{{your-api-key}}",`,
        `    "SecretKey": "{{your-secret-key}}"${hasBody ? ',' : ''}`,
        hasBody ? `    "Content-Type": "application/json"` : null,
        `  }${hasBody ? ',' : ''}`,
        hasBody ? `  body: JSON.stringify(${body})` : null,
        `});`,
        `const data = await response.json();`,
      ].filter(Boolean).join('\n');

    case 'python':
      return [
        `import requests`,
        ``,
        `response = requests.${ep.method.toLowerCase()}(`,
        `    "${url}",`,
        `    headers={`,
        `        "APIKey": "{{your-api-key}}",`,
        `        "SecretKey": "{{your-secret-key}}"`,
        `    }${hasBody ? ',' : ''}`,
        hasBody ? `    json=${body}` : null,
        `)`,
        `data = response.json()`,
      ].filter(Boolean).join('\n');

    case 'csharp':
      return [
        `using var client = new HttpClient();`,
        `client.DefaultRequestHeaders.Add("APIKey", "{{your-api-key}}");`,
        `client.DefaultRequestHeaders.Add("SecretKey", "{{your-secret-key}}");`,
        ``,
        hasBody
          ? [
              `var content = new StringContent(`,
              `    @"${body?.replace(/"/g, '""') ?? ''}", System.Text.Encoding.UTF8, "application/json");`,
              `var response = await client.${capitalize(ep.method.toLowerCase())}Async("${url}", content);`,
            ].join('\n')
          : `var response = await client.${capitalize(ep.method.toLowerCase())}Async("${url}");`,
        `var data = await response.Content.ReadAsStringAsync();`,
      ].filter(Boolean).join('\n');

    case 'go':
      return [
        `package main`,
        ``,
        `import (`,
        `    "fmt"`,
        `    "net/http"`,
        `    "io"`,
        hasBody ? `    "strings"` : null,
        `)`,
        ``,
        `func main() {`,
        hasBody
          ? `    body := strings.NewReader(\`${body}\`)`
          : null,
        hasBody
          ? `    req, _ := http.NewRequest("${ep.method}", "${url}", body)`
          : `    req, _ := http.NewRequest("${ep.method}", "${url}", nil)`,
        `    req.Header.Set("APIKey", "{{your-api-key}}")`,
        `    req.Header.Set("SecretKey", "{{your-secret-key}}")`,
        hasBody ? `    req.Header.Set("Content-Type", "application/json")` : null,
        `    resp, _ := http.DefaultClient.Do(req)`,
        `    defer resp.Body.Close()`,
        `    data, _ := io.ReadAll(resp.Body)`,
        `    fmt.Println(string(data))`,
        `}`,
      ].filter(Boolean).join('\n');

    case 'php':
      return [
        `<?php`,
        `$ch = curl_init("${url}");`,
        `curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);`,
        `curl_setopt($ch, CURLOPT_CUSTOMREQUEST, "${ep.method}");`,
        `curl_setopt($ch, CURLOPT_HTTPHEADER, [`,
        `    "APIKey: {{your-api-key}}",`,
        `    "SecretKey: {{your-secret-key}}"${hasBody ? ',' : ''}`,
        hasBody ? `    "Content-Type: application/json"` : null,
        `]);`,
        hasBody ? `curl_setopt($ch, CURLOPT_POSTFIELDS, '${body}');` : null,
        `$response = curl_exec($ch);`,
        `curl_close($ch);`,
        `$data = json_decode($response, true);`,
      ].filter(Boolean).join('\n');

    case 'java':
      return [
        `import java.net.http.*;`,
        `import java.net.URI;`,
        ``,
        `var client = HttpClient.newHttpClient();`,
        `var request = HttpRequest.newBuilder()`,
        `    .uri(URI.create("${url}"))`,
        `    .header("APIKey", "{{your-api-key}}")`,
        `    .header("SecretKey", "{{your-secret-key}}")`,
        hasBody
          ? `    .method("${ep.method}", HttpRequest.BodyPublishers.ofString("${body?.replace(/"/g, '\\"') ?? ''}"))`
          : `    .method("${ep.method}", HttpRequest.BodyPublishers.noBody())`,
        `    .build();`,
        `var response = client.send(request, HttpResponse.BodyHandlers.ofString());`,
        `System.out.println(response.body());`,
      ].filter(Boolean).join('\n');
  }
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
