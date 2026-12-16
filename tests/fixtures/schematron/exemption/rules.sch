<?xml version="1.0" encoding="UTF-8"?>
<schema xmlns="http://purl.oclc.org/dsdl/schematron">
  <pattern>
    <rule context="chapter[@type = 'appendix']"/>
    <rule context="chapter">
      <assert test="@title">A chapter needs a title.</assert>
    </rule>
  </pattern>
</schema>
