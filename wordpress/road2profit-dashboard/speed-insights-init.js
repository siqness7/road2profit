/**
 * Vercel Speed Insights initialization for Road2Profit Dashboard
 * Based on @vercel/speed-insights v1.3.1
 */
(function() {
    'use strict';
    
    // Initialize the queue if not already present
    if (!window.si) {
        window.si = function() {
            (window.siq = window.siq || []).push(arguments);
        };
    }
    
    // Check if script is already loaded
    var scriptSrc = '/_vercel/speed-insights/script.js';
    if (document.head.querySelector('script[src*="' + scriptSrc + '"]')) {
        return;
    }
    
    // Create and inject the Speed Insights script
    var script = document.createElement('script');
    script.src = scriptSrc;
    script.defer = true;
    script.dataset.sdkn = '@vercel/speed-insights';
    script.dataset.sdkv = '1.3.1';
    
    script.onerror = function() {
        console.log('[Vercel Speed Insights] Failed to load script from ' + scriptSrc + 
                    '. Please check if any content blockers are enabled and try again.');
    };
    
    document.head.appendChild(script);
})();
