/**
 * Format a date string to a short time display (e.g., "2:30 PM").
 */
export function formatTime(dateString) {
  const date = new Date(dateString);
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/**
 * Format a date string to a relative or short date display.
 * Returns "Today", "Yesterday", or "MMM DD".
 */
export function formatDate(dateString) {
  const date = new Date(dateString);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);

  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

/**
 * Parse message content into structured blocks for rendering.
 * Handles code blocks, blank lines, and text paragraphs.
 * Returns an array of { type, content, language? } objects.
 */
export function parseMessageContent(content) {
  if (!content) return [{ type: 'text', content: '' }];

  const blocks = [];
  const lines = content.split('\n');
  let inCodeBlock = false;
  let codeContent = '';
  let codeLanguage = '';

  for (const line of lines) {
    if (line.startsWith('```')) {
      if (inCodeBlock) {
        blocks.push({ type: 'code', content: codeContent.trim(), language: codeLanguage });
        codeContent = '';
        codeLanguage = '';
        inCodeBlock = false;
      } else {
        inCodeBlock = true;
        codeLanguage = line.slice(3).trim();
      }
    } else if (inCodeBlock) {
      codeContent += line + '\n';
    } else if (line.trim() === '') {
      blocks.push({ type: 'break' });
    } else {
      blocks.push({ type: 'text', content: line });
    }
  }

  // Handle unclosed code blocks gracefully
  if (inCodeBlock && codeContent) {
    blocks.push({ type: 'code', content: codeContent.trim(), language: codeLanguage });
  }

  return blocks.length ? blocks : [{ type: 'text', content: content }];
}

/**
 * Format inline text elements: **bold**, `code`, and [links](url).
 * Returns an array of React-renderable segments.
 */
export function formatInlineText(text) {
  if (!text) return [{ type: 'plain', content: '' }];

  const segments = [];
  // Regex for bold, inline code, and links
  const inlineRegex = /(\*\*(.+?)\*\*)|(`([^`]+)`)|(\[([^\]]+)\]\(([^)]+)\))/g;
  let lastIndex = 0;
  let match;

  while ((match = inlineRegex.exec(text)) !== null) {
    // Push any plain text before this match
    if (match.index > lastIndex) {
      segments.push({ type: 'plain', content: text.slice(lastIndex, match.index) });
    }

    if (match[1]) {
      // Bold: **text**
      segments.push({ type: 'bold', content: match[2] });
    } else if (match[3]) {
      // Inline code: `code`
      segments.push({ type: 'inlineCode', content: match[4] });
    } else if (match[5]) {
      // Link: [text](url)
      segments.push({ type: 'link', content: match[6], href: match[7] });
    }

    lastIndex = match.index + match[0].length;
  }

  // Push remaining plain text
  if (lastIndex < text.length) {
    segments.push({ type: 'plain', content: text.slice(lastIndex) });
  }

  return segments.length ? segments : [{ type: 'plain', content: text }];
}

/**
 * Prepare text for natural speech playback.
 * Strips markdown formatting characters, code blocks, and URLs while preserving
 * the full, exact answer text for speech synthesis.
 */
export function cleanTextForSpeech(text) {
  if (!text) return '';
  return text
    // Replace code blocks with plain code or brief note
    .replace(/```[\s\S]*?```/g, (match) => {
      // Extract code inside
      const lines = match.split('\n').slice(1, -1);
      return ' ' + lines.join('. ') + ' ';
    })
    // Replace inline code `...` with plain text
    .replace(/`([^`]+)`/g, '$1')
    // Replace markdown links [label](url) with just label
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    // Remove bold/italic markers
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    // Remove markdown headers
    .replace(/^#+\s+/gm, '')
    // Remove blockquotes
    .replace(/^>\s+/gm, '')
    // Replace bullet points
    .replace(/^[\s]*[-*+]\s+/gm, '')
    // Clean up whitespace
    .replace(/\n+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
