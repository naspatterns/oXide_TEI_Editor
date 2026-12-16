<?xml version="1.0" encoding="UTF-8"?>
<schema xmlns="http://purl.oclc.org/dsdl/schematron" queryBinding="xslt2">
  <pattern>
    <rule context="chapter">
      <assert test="xs:integer(@n) gt 0">@n must be positive.</assert>
      <assert test="@title">A chapter needs a title.</assert>
    </rule>
  </pattern>
</schema>
