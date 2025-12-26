// Injected script that runs in the page context to extract ChatGPT messages
(function() {
    // ChatGPT Monitor Configuration
    window.__CHATGPT_MONITOR_CONFIG = {
        userMessages: {},
        lastMessageCount: 0,
        
        // Extract user messages from DOM in chronological order
        extractUserMessages: function() {
            const messages = [];
            
            // Try different selectors for user messages in ChatGPT
            const userMessageSelectors = [
                '[data-message-author-role="user"]',
                '.text-base:has([data-message-author-role="user"])',
                '[data-testid*="user"]',
                '.group.w-full.text-token-text-primary:has([data-message-author-role="user"])'
            ];
            
            for (let selector of userMessageSelectors) {
                const elements = document.querySelectorAll(selector);
                elements.forEach((element, index) => {
                    const messageText = this.extractMessageText(element);
                    if (messageText && messageText.trim().length > 0) {
                        // Use DOM order for chronological ordering
                        const messageId = this.generateMessageId(messageText, index);
                        const domPosition = this.getDOMPosition(element);
                        
                        messages.push({
                            id: messageId,
                            text: messageText.trim(),
                            domPosition: domPosition,
                            index: index
                        });
                        
                        // Add data attribute for scrolling
                        element.setAttribute('data-message-id', messageId);
                    }
                });
                
                if (messages.length > 0) {
                    break; // Found messages with this selector
                }
            }
            
            // Sort by DOM position to maintain conversation order
            messages.sort((a, b) => a.domPosition - b.domPosition || a.index - b.index);
            
            // Convert to object format for backward compatibility
            const messagesObj = {};
            messages.forEach(msg => {
                messagesObj[msg.id] = msg.text;
            });
            
            return messagesObj;
        },
        
        // Extract text from message element
        extractMessageText: function(element) {
            // Try to find the actual message content
            const contentSelectors = [
                '.whitespace-pre-wrap',
                '[data-message-id]',
                '.prose',
                'p',
                'div'
            ];
            
            for (let selector of contentSelectors) {
                const contentElement = element.querySelector(selector);
                if (contentElement && contentElement.textContent.trim()) {
                    return contentElement.textContent;
                }
            }
            
            // Fallback to element's text content
            return element.textContent || element.innerText || '';
        },
        
        // Get DOM position for proper ordering
        getDOMPosition: function(element) {
            let position = 0;
            let current = element;
            
            while (current.previousElementSibling) {
                current = current.previousElementSibling;
                position++;
            }
            
            // Add parent position for more accurate ordering
            let parent = element.parentElement;
            while (parent && parent !== document.body) {
                let parentPosition = 0;
                let parentSibling = parent.previousElementSibling;
                while (parentSibling) {
                    parentPosition++;
                    parentSibling = parentSibling.previousElementSibling;
                }
                position += parentPosition * 1000; // Weight parent position more
                parent = parent.parentElement;
            }
            
            return position;
        },
        
        // Generate unique message ID
        generateMessageId: function(text, index) {
            const hash = this.simpleHash(text);
            return `msg_${hash}_${index}`;
        },
        
        // Get conversation title from ChatGPT's sidebar
        getConversationTitle: function() {
            // Try to find the conversation title in ChatGPT's sidebar
            const titleSelectors = [
                'nav [data-testid="conversation-title"]',
                'nav .text-token-text-primary',
                '[data-testid="conversation-title"]',
                '.text-token-text-primary:not([data-message-author-role])',
                'h1.text-4xl',
                '.conversation-title'
            ];
            
            for (let selector of titleSelectors) {
                const elements = document.querySelectorAll(selector);
                for (let element of elements) {
                    const text = element.textContent?.trim();
                    if (text && text.length > 3 && text.length < 100 && 
                        !text.includes('ChatGPT') && !text.includes('New chat')) {
                        return text;
                    }
                }
            }
            
            // Fallback: try to get title from the first user message
            const firstMessage = document.querySelector('[data-message-author-role="user"]');
            if (firstMessage) {
                const messageText = this.extractMessageText(firstMessage).substring(0, 50);
                if (messageText.trim()) {
                    return messageText.trim() + (messageText.length > 47 ? '...' : '');
                }
            }
            
            // Final fallback
            return 'New Conversation';
        },
        
        // Detect conversation changes
        getCurrentConversationId: function() {
            // Try to extract conversation ID from URL
            const url = window.location.href;
            const match = url.match(/\/c\/([a-f0-9-]+)/);
            if (match) {
                return match[1];
            }
            
            // Fallback: use page title or a hash of the conversation
            const title = document.title;
            return this.simpleHash(title + url);
        },
        
        // Simple hash function
        simpleHash: function(str) {
            let hash = 0;
            for (let i = 0; i < str.length; i++) {
                const char = str.charCodeAt(i);
                hash = ((hash << 5) - hash) + char;
                hash = hash & hash; // Convert to 32-bit integer
            }
            return Math.abs(hash).toString(36);
        },
        
        // Filter user messages (main method called by content script)
        filterUserMessages: function() {
            return this.extractUserMessages();
        },
        
        // Add user messages from POST requests (fallback method)
        addUserPostRequests: function() {
            return {}; // Will be populated by network interception
        },
        
        // Scroll to specific message
        scrollToMessage: function(messageId) {
            const element = document.querySelector(`[data-message-id="${messageId}"]`);
            if (element) {
                element.scrollIntoView({ behavior: 'smooth', block: 'center' });
                
                // Highlight the message
                element.style.backgroundColor = 'rgba(96, 165, 250, 0.2)';
                element.style.borderRadius = '8px';
                element.style.transition = 'background-color 0.3s ease';
                
                setTimeout(() => {
                    element.style.backgroundColor = '';
                }, 3000);
                
                return true;
            }
            return false;
        }
    };
    
    // Monitor for new messages and conversation changes
    let observer = null;
    let currentConversationId = null;
    
    function startMonitoring() {
        const targetNode = document.body;
        const config = { childList: true, subtree: true };
        
        // Track current conversation
        currentConversationId = window.__CHATGPT_MONITOR_CONFIG.getCurrentConversationId();
        
        observer = new MutationObserver(function(mutationsList) {
            let shouldUpdate = false;
            let conversationChanged = false;
            
            // Check if conversation changed
            const newConversationId = window.__CHATGPT_MONITOR_CONFIG.getCurrentConversationId();
            if (newConversationId !== currentConversationId) {
                currentConversationId = newConversationId;
                conversationChanged = true;
                shouldUpdate = true;
            }
            
            for (let mutation of mutationsList) {
                if (mutation.type === 'childList') {
                    // Check if new message elements were added
                    mutation.addedNodes.forEach(node => {
                        if (node.nodeType === Node.ELEMENT_NODE) {
                            const hasUserMessage = node.querySelector && (
                                node.querySelector('[data-message-author-role="user"]') ||
                                node.matches('[data-message-author-role="user"]')
                            );
                            
                            if (hasUserMessage) {
                                shouldUpdate = true;
                            }
                        }
                    });
                }
            }
            
            if (shouldUpdate) {
                setTimeout(() => {
                    notifyContentScript(conversationChanged);
                }, 500); // Delay to ensure DOM is fully updated
            }
        });
        
        observer.observe(targetNode, config);
        
        // Also monitor URL changes for conversation switching
        let lastUrl = location.href;
        new MutationObserver(() => {
            const url = location.href;
            if (url !== lastUrl) {
                lastUrl = url;
                setTimeout(() => {
                    notifyContentScript(true); // Conversation changed
                }, 1000);
            }
        }).observe(document, {subtree: true, childList: true});
    }
    
    function notifyContentScript(conversationChanged = false) {
        const userMessages = window.__CHATGPT_MONITOR_CONFIG.filterUserMessages();
        const currentMessageCount = Object.keys(userMessages).length;
        const conversationId = window.__CHATGPT_MONITOR_CONFIG.getCurrentConversationId();
        const conversationTitle = window.__CHATGPT_MONITOR_CONFIG.getConversationTitle();
        
        // Always notify on conversation change, or when new messages are detected
        if (conversationChanged || currentMessageCount > window.__CHATGPT_MONITOR_CONFIG.lastMessageCount) {
            window.__CHATGPT_MONITOR_CONFIG.lastMessageCount = currentMessageCount;
            window.__CHATGPT_MONITOR_CONFIG.userMessages = userMessages;
            
            document.dispatchEvent(new CustomEvent('chatgpt-messages-updated', {
                detail: {
                    messages: userMessages,
                    count: currentMessageCount,
                    conversationId: conversationId,
                    conversationTitle: conversationTitle,
                    conversationChanged: conversationChanged
                }
            }));
        }
    }
    
    // Start monitoring when DOM is ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', startMonitoring);
    } else {
        startMonitoring();
    }
    
    // Initial extraction after a short delay
    setTimeout(() => {
        notifyContentScript();
    }, 2000);
    
    console.log('ChatGPT AskNav injected script loaded');
})();